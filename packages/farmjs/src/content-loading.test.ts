import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocsServer, createFarmDocsRuntimeHandler, listFarmDocsPages } from "./server.js";

let rootDir: string;
const config = { entry: "docs", telemetry: false, sitemap: true, robots: true };
const request = (route: string, init?: RequestInit) =>
  new Request(`https://example.test${route}`, init);

function write(name: string, content: string) {
  const file = path.join(rootDir, "docs", name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function trackSources() {
  const read = vi.spyOn(fs, "readFileSync");
  return () =>
    read.mock.calls
      .map(([file]) => path.relative(rootDir, String(file)).replaceAll("\\", "/"))
      .filter((file) => file.startsWith("docs/"));
}

beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "farm-docs-loading-"));
  write("page.md", "---\ntitle: Home\n---\n# Home");
  write("guide/page.mdx", "---\ntitle: Guide\n---\n# Guide\n\n<Human>Human body</Human>");
  write("guide/agent.md", "# Agent guide\n\nAgent override.");
  write("guide/more.md", "# More");
  write("private.md", "---\naudience: agent\n---\n# Runbook");
});

it("refreshes every representation after same-size edits and removals in a reused editable handler", async () => {
  const handle = createFarmDocsRuntimeHandler(
    { ...config, llmsTxt: true },
    { rootDir, immutableContent: false },
  );
  const body = async (pathname: string) => (await handle(request(pathname)))?.text();
  for (const [term, absent] of [
    ["firstquartz", "otherquartz"],
    ["otherquartz", "firstquartz"],
  ]) {
    write("fresh.md", `# Fresh\n\n${term}`);
    expect(await body("/docs/fresh.md")).toContain(term);
    expect(await body("/api/docs?query=" + term)).toContain("/docs/fresh");
    expect(await body("/api/docs?query=" + absent)).not.toContain("/docs/fresh");
    expect(await body("/llms-full.txt")).toContain(term);
  }
  fs.unlinkSync(path.join(rootDir, "docs", "fresh.md"));
  expect(await handle(request("/docs/fresh.md"))).toBeNull();
  expect(await body("/api/docs?query=otherquartz")).not.toContain("/docs/fresh");
  expect(await body("/llms-full.txt")).not.toContain("otherquartz");
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(rootDir, { recursive: true, force: true });
});

describe("Farm.js content loading", () => {
  it.each([false, true])(
    "reserves agent.md for its owner without hiding agent pages (bundled %s)",
    async (bundled) => {
      function server(withPage: boolean) {
        if (withPage) write("guide/agent/page.md", "# Agent UI");
        return createDocsServer({
          ...config,
          rootDir,
          _preloadedContent: bundled
            ? {
                "/docs/guide/page.mdx": "# Guide",
                "/docs/guide/agent.md": "# Agent guide",
                ...(withPage ? { "/docs/guide/agent/page.md": "# Agent UI" } : {}),
              }
            : undefined,
        });
      }
      const docs = server(false);
      const target = { pathname: "/docs/guide/agent" };
      expect(await (await docs.handle(request("/docs/guide.md")))?.text()).toContain("Agent guide");
      await expect(docs.load(target)).rejects.toMatchObject({ status: 404 });
      expect((await server(true).load(target)).sourcePath).toBe("/docs/guide/agent/page.md");
    },
  );
  it("lists human prerender paths in file order without reading sidecars or timestamps", () => {
    write("guide/index.md", "# Alternate");
    write("guide/hidden.mdx", "---\naudience: agent\n---\n# Hidden");
    write(".farm-docs-last-modified.json", "{}");
    const sources = trackSources();
    const stat = vi.spyOn(fs, "statSync");
    expect(listFarmDocsPages({ ...config, docsPath: "/manual" }, { rootDir })).toEqual([
      "/manual/guide",
      "/manual/guide/more",
      "/manual/guide",
      "/manual",
    ]);
    expect(sources()).not.toContain("docs/guide/agent.md");
    expect(sources()).not.toContain("docs/.farm-docs-last-modified.json");
    expect(stat.mock.calls.filter(([file]) => String(file).startsWith(rootDir))).toHaveLength(0);
  });

  it("answers robots and empty searches without preparing the site", async () => {
    const handle = createFarmDocsRuntimeHandler(config, { rootDir, immutableContent: true });
    const sources = trackSources();
    expect((await handle(request("/robots.txt")))?.status).toBe(200);
    expect(await (await handle(request("/api/docs")))?.text()).toBe("[]");
    expect(sources()).toEqual([]);
    expect(await (await handle(request("/sitemap.xml")))?.text()).toContain("/docs/guide");
    expect(sources()).toContain("docs/guide/page.mdx");
  });

  it("reads only the matched page and sidecar until the full index is needed", async () => {
    write(
      ".farm-docs-last-modified.json",
      JSON.stringify({ version: 1, pages: { "guide/agent.md": "2026-11-30T22:27:57Z" } }),
    );
    const handle = createFarmDocsRuntimeHandler(config, { rootDir, immutableContent: true });
    const sources = trackSources();
    const response = await handle(request("/docs/guide.md"));
    expect(response?.headers.get("Last-Modified")).toBe("Mon, 30 Nov 2026 22:27:57 GMT");
    const body = await response!.text();
    expect(body).toContain("Agent override.");
    expect(body).not.toContain("Human body");
    expect(await (await handle(request("/api/docs?format=markdown&path=guide")))?.text()).toBe(
      body,
    );
    expect(sources()).toEqual([
      "docs/.farm-docs-last-modified.json",
      "docs/guide/page.mdx",
      "docs/guide/agent.md",
    ]);
    expect(await (await handle(request("/docs/private.md")))?.text()).toContain("Runbook");
    expect(await (await handle(request("/api/docs?query=guide")))?.text()).toContain("/docs/guide");
    expect(await (await handle(request("/docs/guide.md")))?.text()).toBe(body);
    expect(sources().filter((file) => file === "docs/guide/page.mdx")).toHaveLength(1);
  });

  it("rechecks access after a guarded read and after building the public index", async () => {
    write("secret.md", "---\ntitle: Launch\n---\n# Launch\n\nConfidential plans.");
    const handle = createFarmDocsRuntimeHandler(
      { ...config, llmsTxt: true },
      {
        rootDir,
        immutableContent: true,
        isPathGuarded: (url) => url === "/docs/secret",
      },
    );
    const guarded = () => handle(request("/docs/secret", { headers: { accept: "text/markdown" } }));
    expect(await (await guarded())?.text()).toContain("Confidential plans.");
    for (const route of ["/docs/secret.md", "/api/docs?format=markdown&path=secret"]) {
      // The host handles a missing route when the adapter returns null.
      expect(await handle(request(route))).toBeNull();
    }
    for (const route of ["/api/docs?query=launch", "/sitemap.xml", "/llms-full.txt"]) {
      const response = await handle(request(route));
      expect(response?.status).toBe(200);
      expect(await response!.text()).not.toMatch(/Confidential plans|\/docs\/secret/);
    }
    expect(await (await guarded())?.text()).toContain("Confidential plans.");
  });

  it("matches the full index for duplicate routes, protected pages, misses and traversal-like slugs", async () => {
    write("guide/index.md", "---\ntitle: First guide\n---\n# First guide");
    write(
      "restricted.md",
      "---\nagent:\n  access:\n    visibility: authenticated\n---\nRestricted text",
    );
    fs.writeFileSync(path.join(rootDir, "outside.md"), "Outside text");
    const options = {
      ...config,
      rootDir,
      _isPathGuarded: (url: string) => url === "/docs/private",
    };
    const full = createDocsServer(options);
    for (const req of [
      request("/docs/guide.md"),
      request("/api/docs?format=markdown&path=/docs/guide"),
      request("/docs/private.md"),
      request("/docs/private", { headers: { accept: "text/markdown" } }),
      request("/docs/restricted.md"),
      request("/docs/missing.md"),
      request("/api/docs?format=markdown&path=..%2Foutside"),
    ]) {
      const server = createDocsServer({ ...options, _immutableContent: true });
      const actual = await server.GET({ request: req.clone() });
      const expected = await full.GET({ request: req });
      expect(actual.status).toBe(expected.status);
      expect(Object.fromEntries(actual.headers)).toEqual(Object.fromEntries(expected.headers));
      const body = await actual.text();
      expect(body).toBe(await expected.text());
      expect(body).not.toMatch(/Outside text|Restricted text/);
    }
  });

  it("retries a failed read and keeps locales and new builds separate", async () => {
    write("en/page.md", "---\ntitle: [invalid\n---\nBroken");
    write("fr/page.md", "# Bienvenue");
    const create = () =>
      createFarmDocsRuntimeHandler(
        {
          ...config,
          i18n: { locales: ["en", "fr"], defaultLocale: "en" },
        },
        { rootDir, immutableContent: true },
      );
    const handle = create();
    await expect(handle(request("/docs.md"))).rejects.toThrow();
    write("en/page.md", "# Repaired");
    expect(await (await handle(request("/docs.md")))?.text()).toContain("Repaired");
    expect(await (await handle(request("/docs.md?lang=fr")))?.text()).toContain("Bienvenue");
    write("en/page.md", "# Updated");
    expect(await (await create()(request("/docs.md")))?.text()).toContain("Updated");
  });
});
