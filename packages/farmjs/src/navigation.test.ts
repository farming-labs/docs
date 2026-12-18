import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { DocsConfig } from "@farming-labs/docs";
import { createFarmDocsRuntimeHandler, type DocsServerLoadResult } from "./server.js";
import { createFarmDocsNavigator, type FarmDocsNavigationEnvironment } from "./navigation.js";
import { FARM_DOCS_NAVIGATION_HEADER, getFarmDocsPagePathFromDataPath } from "./runtime.js";

/** The page a request is for, whether it asked the page's data file or the page itself. */
const requestedPage = (url: string) => {
  const pathname = new URL(url).pathname;
  return getFarmDocsPagePathFromDataPath(pathname) ?? pathname;
};

function page(url: string, title: string): DocsServerLoadResult {
  return {
    tree: { name: "Docs", children: [] },
    flatPages: [],
    url,
    title,
    rawContent: `# ${title}`,
    sourcePath: `${url}/page.md`,
    entry: "docs",
    previousPage: null,
    nextPage: null,
    lastModified: "August 13, 2026",
    structuredData: "{}",
  };
}

function harness(
  fetchImpl: FarmDocsNavigationEnvironment["fetch"],
  prepare?: (page: DocsServerLoadResult) => Promise<void>,
) {
  let href = "https://docs.example/docs";
  const assigned: string[] = [];
  const history: Array<{ mode: "push" | "replace"; url: string }> = [];
  const pending: boolean[] = [];
  const scroll: string[] = [];
  const data: Array<{ page: DocsServerLoadResult; scrollTarget: string | null }> = [];
  let reloads = 0;

  const environment: FarmDocsNavigationEnvironment = {
    getHref: () => href,
    fetch: fetchImpl,
    assign: (url) => assigned.push(url),
    reload: () => {
      reloads += 1;
    },
    updateHistory: (mode, url) => {
      href = url.href;
      history.push({ mode, url: url.href });
    },
    setPending: (value) => pending.push(value),
    scheduleScroll: (url) => scroll.push(url.href),
  };

  const navigator = createFarmDocsNavigator({
    config: { entry: "docs" } as DocsConfig,
    data: page("/docs", "Overview"),
    environment,
    prepare,
    onData: (nextPage, target) => data.push({ page: nextPage, scrollTarget: target?.href ?? null }),
  });

  return {
    navigator,
    assigned,
    history,
    pending,
    scroll,
    data,
    reloads: () => reloads,
  };
}

describe("createFarmDocsNavigator", () => {
  it("keeps the current shell visible until page data is ready", async () => {
    let resolveFetch: ((response: Response) => void) | undefined;
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const test = harness(fetchImpl);

    const navigation = test.navigator.navigate("/docs/guides", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });

    expect(test.pending).toEqual([true]);
    expect(test.data).toEqual([]);
    expect(test.history).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://docs.example/docs/guides/__farm_docs_data.json",
      expect.objectContaining({
        cache: "no-cache",
        headers: { Accept: "application/json" },
      }),
    );

    resolveFetch?.(Response.json({ data: page("/docs/guides", "Guides") }));
    await navigation;

    expect(test.history).toEqual([{ mode: "push", url: "https://docs.example/docs/guides" }]);
    expect(test.data[0]).toMatchObject({
      page: { title: "Guides", url: "/docs/guides" },
      scrollTarget: "https://docs.example/docs/guides",
    });
    expect(test.pending).toEqual([true, false]);
    expect(test.assigned).toEqual([]);
  });

  it("restores page data on back and forward navigation without writing history again", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      const pathname = requestedPage(url);
      return Response.json({
        data: page(pathname, pathname === "/docs/guides" ? "Guides" : "Overview"),
      });
    });
    const test = harness(fetchImpl);

    await test.navigator.navigate("/docs/guides", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });
    await test.navigator.navigate("/docs", {
      history: "none",
      scroll: false,
      fallback: "reload",
    });

    expect(test.history).toHaveLength(1);
    expect(test.data.map(({ page: value }) => value.title)).toEqual(["Guides", "Overview"]);
    expect(test.data[1]?.scrollTarget).toBeNull();
    expect(test.reloads()).toBe(0);
  });

  it("uses hard-navigation fallbacks only when a soft request fails", async () => {
    const pushFailure = harness(async () => new Response("Unavailable", { status: 503 }));
    await pushFailure.navigator.navigate("/docs/guides", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });

    expect(pushFailure.assigned).toEqual(["https://docs.example/docs/guides"]);
    expect(pushFailure.data).toEqual([]);

    const popFailure = harness(async () => new Response("Unavailable", { status: 503 }));
    await popFailure.navigator.navigate("/docs/guides", {
      history: "none",
      scroll: false,
      fallback: "reload",
    });

    expect(popFailure.reloads()).toBe(1);
    expect(popFailure.assigned).toEqual([]);
  });

  it("preserves normal browser behavior for non-docs and same-page hash links", async () => {
    const fetchImpl = vi.fn<FarmDocsNavigationEnvironment["fetch"]>();
    const test = harness(fetchImpl);

    await test.navigator.navigate("/dashboard", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });
    await test.navigator.navigate("/docs#install", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });

    expect(test.assigned).toEqual(["https://docs.example/dashboard"]);
    expect(test.history).toEqual([{ mode: "push", url: "https://docs.example/docs#install" }]);
    expect(test.scroll).toEqual(["https://docs.example/docs#install"]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("prepares a page before showing it or writing history", async () => {
    let finishPrepare: (() => void) | undefined;
    const prepare = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishPrepare = resolve;
        }),
    );
    const test = harness(
      async () => Response.json({ data: page("/docs/guides", "Guides") }),
      prepare,
    );

    const navigation = test.navigator.navigate("/docs/guides", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());

    expect(prepare.mock.calls[0]?.[0]).toMatchObject({ url: "/docs/guides" });
    expect(test.data).toEqual([]);
    expect(test.history).toEqual([]);
    expect(test.pending).toEqual([true]);

    finishPrepare?.();
    await navigation;

    expect(test.data[0]?.page.title).toBe("Guides");
    expect(test.history).toEqual([{ mode: "push", url: "https://docs.example/docs/guides" }]);
    expect(test.pending).toEqual([true, false]);
  });

  it("falls back to a full navigation when a page cannot be prepared", async () => {
    const test = harness(
      async () => Response.json({ data: page("/docs/guides", "Guides") }),
      async () => {
        throw new Error("chunk failed");
      },
    );

    await test.navigator.navigate("/docs/guides", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });

    expect(test.assigned).toEqual(["https://docs.example/docs/guides"]);
    expect(test.data).toEqual([]);
    expect(test.history).toEqual([]);
  });

  it("never shows an older page that finishes preparing after a newer one", async () => {
    const finish = new Map<string, () => void>();
    const test = harness(
      async (url) => {
        const pathname = requestedPage(url);
        return Response.json({ data: page(pathname, pathname) });
      },
      (next) =>
        new Promise<void>((resolve) => {
          finish.set(next.url, resolve);
        }),
    );

    const first = test.navigator.navigate("/docs/slow", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });
    await vi.waitFor(() => expect(finish.has("/docs/slow")).toBe(true));
    const second = test.navigator.navigate("/docs/fast", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });
    await vi.waitFor(() => expect(finish.has("/docs/fast")).toBe(true));

    finish.get("/docs/fast")?.();
    await second;
    finish.get("/docs/slow")?.();
    await first;

    expect(test.data.map((entry) => entry.page.url)).toEqual(["/docs/fast"]);
    expect(test.history).toEqual([{ mode: "push", url: "https://docs.example/docs/fast" }]);
  });

  it.each(["anchor", "assign", "reload"] as const)(
    "ignores an obsolete page import after a newer navigation (%s)",
    async (scenario) => {
      const entered = Promise.withResolvers<void>();
      const finish = Promise.withResolvers<void>();
      const test = harness(
        async (url) => Response.json({ data: page(requestedPage(url), "Guide") }),
        async (next) => {
          if (next.url === "/docs/slow") {
            entered.resolve();
            await finish.promise;
          }
        },
      );
      const push = { history: "push", scroll: true, fallback: "assign" } as const;
      const slow = test.navigator.navigate(
        "/docs/slow",
        scenario === "reload" ? { history: "none", scroll: false, fallback: "reload" } : push,
      );
      await entered.promise;
      const latest = scenario === "anchor" ? "/docs#usage" : "/docs/fast";
      await test.navigator.navigate(latest, push);
      expect(test.pending.at(-1)).toBe(false);
      if (scenario === "anchor") finish.resolve();
      else finish.reject(new Error("stale module failed"));
      await slow;
      expect(test.history).toEqual([{ mode: "push", url: "https://docs.example" + latest }]);
      expect(test.data.map(({ page }) => page.url)).toEqual(scenario === "anchor" ? [] : [latest]);
      expect(test.assigned).toEqual([]);
      expect(test.reloads()).toBe(0);
    },
  );

  it("asks the page's own URL for its data when the data file does not answer", async () => {
    const fetchImpl = vi.fn<FarmDocsNavigationEnvironment["fetch"]>(async (url) =>
      new URL(url).pathname.endsWith("/__farm_docs_data.json")
        ? Response.json({ error: "Documentation page not found." }, { status: 404 })
        : Response.json({ data: page("/docs/guides", "Guides") }),
    );
    const test = harness(fetchImpl);

    await test.navigator.navigate("/docs/guides", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });

    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      "https://docs.example/docs/guides/__farm_docs_data.json",
      "https://docs.example/docs/guides",
    ]);
    expect(fetchImpl.mock.calls[1]?.[1]).toMatchObject({
      cache: "no-store",
      headers: { Accept: "application/json", [FARM_DOCS_NAVIGATION_HEADER]: "1" },
    });
    expect(test.data[0]?.page.title).toBe("Guides");
    expect(test.assigned).toEqual([]);
  });

  it("shows a prerendered page from the HTML a static file answers with", async () => {
    const render = createFarmDocsRuntimeHandler(
      {
        entry: "docs",
        _preloadedContent: {
          "/docs/page.md": "# Overview",
          "/docs/guides.md": `---\ntitle: Guides\ndescription: 'Quotes "}, data: {" and </script> stay text.'\n---\n# Guides`,
        },
      },
      {
        clientEntry: "/farm-client.js",
        loadReactModule: async () => ({
          FarmDocsPage: ({ data }) => createElement("main", null, data.title),
        }),
      },
    );
    const html = await (await render(new Request("https://docs.example/docs/guides")))!.text();
    const test = harness(
      async () => new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
    );

    await test.navigator.navigate("/docs/guides", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });

    expect(test.assigned).toEqual([]);
    expect(test.data[0]?.page).toMatchObject({
      title: "Guides",
      url: "/docs/guides",
      description: 'Quotes "}, data: {" and </script> stay text.',
    });
    expect(test.history).toEqual([{ mode: "push", url: "https://docs.example/docs/guides" }]);
  });

  it("navigates in full to an HTML page that carries no docs data", async () => {
    const test = harness(
      async () =>
        new Response("<!doctype html><p>Signed out</p>", {
          headers: { "Content-Type": "text/html" },
        }),
    );

    await test.navigator.navigate("/docs/guides", {
      history: "push",
      scroll: true,
      fallback: "assign",
    });

    expect(test.data).toEqual([]);
    expect(test.assigned).toEqual(["https://docs.example/docs/guides"]);
  });
});
