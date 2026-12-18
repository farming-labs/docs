import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createFarmDocsRuntimeHandler, listFarmDocsPages } from "./server.js";

let rootDir: string;
function write(name: string, text: string) {
  const file = path.join(rootDir, "docs", name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}
beforeEach(() => {
  rootDir = mkdtempSync(path.join(tmpdir(), "farm-docs-routes-"));
});
afterEach(() => rmSync(rootDir, { recursive: true, force: true }));
const req = (url: string, headers?: Record<string, string>) =>
  new Request("https://docs.test" + url, { headers });
const options = (rootDir: string) => ({
  rootDir,
  immutableContent: true,
  loadUIModule: async () => ({
    FarmDocsPage: ({ data }: { data: { title: string } }) => data.title,
  }),
});

it("opens discovered filenames through URL paths, Markdown, and navigation", async () => {
  const config = { entry: "docs" };
  for (const slug of ["café", "how to", "日本語", "100%", "literal%20space", "what#now"]) {
    write(slug + "/page.md", `---\ntitle: Guide\n---\n# Guide\n\n${slug}`);
  }
  const handle = createFarmDocsRuntimeHandler(config, options(rootDir));
  const pages = listFarmDocsPages(config, { rootDir });
  expect(pages).toHaveLength(6);
  for (const slug of ["café", "how to", "日本語", "100%", "literal%20space", "what#now"]) {
    const route = "/docs/" + encodeURIComponent(slug);
    expect((await handle(req(route)))?.status).toBe(200);
    expect(pages).toContain(route);
    expect(await (await handle(req(route + ".md")))?.text()).toContain(slug);
    const data = await (await handle(req(route + "/__farm_docs_data.json")))?.json();
    expect(data.data).toMatchObject({ slug, sourcePath: `/docs/${slug}/page.md`, url: route });
    expect(data.data.flatPages.map((p: { url: string }) => p.url)).toContain(route);
  }
});
it("keeps segments distinct in a bundled page map", async () => {
  const handle = createFarmDocsRuntimeHandler(
    { entry: "docs", _preloadedContent: { "/docs/nested/café.md": "# Coffee" } },
    options(rootDir),
  );
  expect((await handle(req("/docs/nested/caf%C3%A9")))?.status).toBe(200);
  expect(await handle(req("/docs/nested%2Fcaf%C3%A9"))).toBeNull();
  expect(await handle(req("/docs/nested/%FF"))).toBeNull();
});

it("preserves fragments, queries, and escaped paths in configured sidebar links", async () => {
  write("storage.md", "# Storage");
  const handle = createFarmDocsRuntimeHandler(
    {
      entry: "docs",
      docsPath: "/manual",
      navigation: {
        sidebar: [
          { label: "Hosted", slug: "storage#hosted-by-farmjs-infra" },
          { label: "Café", slug: "caf%C3%A9?lang=fr#install" },
        ],
      },
    },
    options(rootDir),
  );
  const data = await (await handle(req("/manual/storage/__farm_docs_data.json")))?.json();
  expect(data.data.flatPages.map((page: { url: string }) => page.url)).toEqual([
    "/manual/storage#hosted-by-farmjs-infra",
    "/manual/caf%C3%A9?lang=fr#install",
  ]);
});
