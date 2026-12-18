import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createFarmDocsRuntimeHandler, listFarmDocsRoutes, listFarmDocsPages } from "./server.js";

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

it.each(["/manual", "/learn/v1", "/", ""])(
  "keeps the docs source under entry for public prefix %j",
  async (docsPath) => {
    write("page.md", "# Home");
    write("guide.md", "---\ntitle: Searchable\n---\n# Searchable");
    const config = { entry: "docs", docsPath, telemetry: false, mcp: false };
    const handle = createFarmDocsRuntimeHandler(config, options(rootDir));
    const prefix = docsPath === "/" ? "" : docsPath;
    const route = prefix + "/guide";
    const root = prefix || "/";
    expect(listFarmDocsPages(config, { rootDir })).toContain(route);
    expect(listFarmDocsRoutes(config).prefixes).toContain(root);
    expect((await handle(req(route)))?.status).toBe(200);
    expect((await handle(req(root)))?.status).toBe(200);
    const nav = await (await handle(req(route + "/__farm_docs_data.json")))?.json();
    expect(nav.data).toMatchObject({
      url: route,
      sourcePath: "/docs/guide.md",
      previousPage: { url: root },
    });
    const md = await handle(req(route + ".md"));
    expect(md?.status).toBe(200);
    expect(md?.headers.get("link")).toContain(`<https://docs.test${route}>`);
    expect(await (await handle(req(route, { accept: "text/markdown" })))?.text()).toContain(
      "Searchable",
    );
    expect(await (await handle(req("/api/docs?format=markdown&path=guide")))?.text()).toContain(
      "Searchable",
    );
    const results = await (await handle(req("/api/docs?query=Searchable")))?.json();
    expect(results[0].url.split("#")[0]).toBe(route);
    expect(await handle(req("/docs/guide"))).toBeNull();
    expect(await handle(req("/unrelated"))).toBeNull();
  },
);
