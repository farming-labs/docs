import { expect, it, vi } from "vitest";
import { createFarmDocsRuntimeHandler, createDocsServer } from "./server.js";
import { createFarmDocsNavigator } from "./navigation.js";
const config = {
  entry: "docs",
  i18n: { locales: ["en", "fr"], defaultLocale: "en" },
  _preloadedContent: {
    "/docs/en/guide.md": "---\ntitle: English\n---\n# English",
    "/docs/fr/guide.md": "---\ntitle: French\n---\n# French",
  },
};
const handler = createFarmDocsRuntimeHandler(config, {
  immutableContent: true,
  loadUIModule: async () => ({ FarmDocsPage: ({ data }) => data.title }),
});
const base = "https://docs.test/docs/guide";

it("varies cached HTML and both navigation responses by resolved locale", async () => {
  for (const [query, title, lang] of [
    ["?lang=fr", "French", "fr"],
    ["", "English", "en"],
    ["?locale=fr", "French", "fr"],
    ["?lang=bad", "English", "en"],
  ]) {
    const html = await (await handler(new Request(base + query)))?.text();
    expect(html).toContain(`lang="${lang}"`);
    expect(html).toContain(title);
    const file = await handler(new Request(base + "/__farm_docs_data.json" + query));
    const header = await handler(
      new Request(base + query, { headers: { "x-farm-docs-navigation": "1" } }),
    );
    for (const res of [file, header])
      expect(await res?.json()).toMatchObject({ data: { title, locale: lang } });
  }
});

it("bypasses a default-language static file and can switch back on the same page", async () => {
  let href = base;
  const show = vi.fn();
  const navigator = createFarmDocsNavigator({
    config,
    data: await createDocsServer(config).load({ pathname: "/docs/guide" }),
    environment: {
      getHref: () => href,
      fetch: async (url, init) => (await handler(new Request(url, init)))!,
      updateHistory: (_, url) => {
        href = url.href;
      },
      assign: () => {
        throw new Error("unexpected full load");
      },
      reload: vi.fn(),
      setPending: vi.fn(),
      scheduleScroll: vi.fn(),
    },
    onData: (data) => show(data.title),
  });
  for (const url of [base + "?lang=fr", base + "?lang=fr#install", base])
    await navigator.navigate(url, { history: "push", scroll: true, fallback: "assign" });
  expect(show.mock.calls).toEqual([["French"], ["English"]]);
  navigator.dispose();
});
