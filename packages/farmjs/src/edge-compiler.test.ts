import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as content from "./content.js";
import { compileFarmDocsEdgeManifest } from "./edge-compiler.js";

const roots: string[] = [];

async function createFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "farming-labs-farm-edge-"));
  roots.push(root);
  const contentDir = path.join(root, "content", "docs");
  await fs.mkdir(path.join(contentDir, "guide"), { recursive: true });
  await fs.writeFile(
    path.join(contentDir, "page.md"),
    "---\ntitle: Home\ndescription: Edge docs\n---\n\n# Home\n\nWelcome.\n",
  );
  await fs.writeFile(
    path.join(contentDir, "guide", "page.md"),
    "---\ntitle: Guide\n---\n\n# Guide\n\nBuild at the edge.\n",
  );
  return { root, contentDir };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe("compileFarmDocsEdgeManifest", () => {
  it("uses the same encoded key for requests and compiled responses", async () => {
    const { root, contentDir } = await createFixture();
    await fs.writeFile(path.join(contentDir, "café guide.md"), "# Coffee");
    const manifest = await compileFarmDocsEdgeManifest(
      { entry: "docs", contentDir, mcp: false, telemetry: false, ai: { enabled: false } },
      { rootDir: root, clientEntry: "/client.js", stylesheets: [] },
    );
    const page = "/docs/caf%C3%A9%20guide";
    expect(manifest.routes[page]?.body).toContain("Coffee");
    expect(manifest.routes[page + ".md"]?.body).toContain("# Coffee");
    expect(manifest.navigation[page]?.body).toBe(
      manifest.routes[page + "/__farm_docs_data.json"]?.body,
    );
    expect(manifest.api.markdown["café guide"]?.body).toContain("# Coffee");
  });
  it.each(["/learn", "/"])("compiles page URLs and search for %s", async (docsPath) => {
    const { root, contentDir } = await createFixture();
    const manifest = await compileFarmDocsEdgeManifest(
      { entry: "docs", contentDir, docsPath, mcp: false, telemetry: false, ai: { enabled: false } },
      { rootDir: root, clientEntry: "/client.js", stylesheets: [] },
    );
    const page = docsPath === "/" ? "/guide" : "/learn/guide";
    expect(manifest.routes[page]?.body).toContain("Build at the edge.");
    expect(manifest.routes[page + ".md"]?.body).toContain("# Guide");
    expect(manifest.api.search.pages.map((p) => p.url)).toContain(page);
    expect(manifest.routes[page + "/__farm_docs_data.json"]?.body).toBe(
      manifest.navigation[page]?.body,
    );
  });
  it("precompiles pages, navigation, CSS, and custom API routes without build paths", async () => {
    const { root, contentDir } = await createFixture();
    const manifest = await compileFarmDocsEdgeManifest(
      {
        entry: "docs",
        docsPath: "/docs",
        contentDir,
        nav: { title: "Edge Docs" },
        cloud: { apiRoute: "/internal/docs" },
        search: true,
        mcp: false,
        telemetry: false,
        ai: { enabled: false },
      },
      {
        rootDir: root,
        clientEntry: "/farm-client.js",
        stylesheets: ["/farm-fonts.css", "/assets/globals.css"],
      },
    );

    expect(manifest).toMatchObject({
      protocol: 1,
      entry: "/docs",
      apiPath: "/internal/docs",
      api: { search: { siteTitle: "Edge Docs" } },
    });
    expect(manifest.routes["/docs"]?.body).toContain("Home");
    expect(manifest.routes["/docs"]?.body).toContain("Welcome.");
    expect(manifest.routes["/docs"]?.body).not.toContain("Page module missing");
    expect(manifest.routes["/docs/guide.md"]?.body).toContain("# Guide");
    expect(manifest.routes["/__farm_docs/browser.css"]?.headers).toContainEqual([
      "content-type",
      "text/css; charset=utf-8",
    ]);
    expect(JSON.parse(manifest.navigation["/docs/guide"]!.body)).toMatchObject({
      data: { title: "Guide", url: "/docs/guide" },
    });
    // Client navigation asks the data URL first; the snapshot answers it by path.
    expect(JSON.parse(manifest.routes["/docs/guide/__farm_docs_data.json"]!.body)).toEqual(
      JSON.parse(manifest.navigation["/docs/guide"]!.body),
    );
    expect(manifest.api.markdown.guide?.body).toContain("# Guide");
    for (const [alias, canonical] of [
      ["/AGENT.md", "/AGENTS.md"],
      ["/.well-known/AGENT.md", "/AGENTS.md"],
      ["/.well-known/llms.txt", "/llms.txt"],
      ["/.well-known/llms-full.txt", "/llms-full.txt"],
    ]) {
      expect(manifest.routes[alias!]?.status).toBe(200);
      expect(manifest.routes[alias!]?.body).toBe(manifest.routes[canonical!]?.body);
    }
    expect(JSON.stringify(manifest)).not.toContain(root);
    expect(JSON.stringify(manifest)).not.toContain(contentDir);
  });

  it("reads the navigation tree once per snapshot and picks up edits on rebuild", async () => {
    const { root, contentDir } = await createFixture();
    const readTree = vi.spyOn(content, "loadDocsNavTree");
    const compile = () =>
      compileFarmDocsEdgeManifest(
        { entry: "docs", contentDir, mcp: false, telemetry: false },
        { rootDir: root, clientEntry: "/farm-client.js", stylesheets: [] },
      );
    const first = await compile();
    expect(readTree).toHaveBeenCalledTimes(1);
    expect(JSON.parse(first.navigation["/docs"]!.body).data.flatPages).toContainEqual(
      expect.objectContaining({ name: "Guide", url: "/docs/guide" }),
    );

    await fs.writeFile(
      path.join(contentDir, "guide", "page.md"),
      "---\ntitle: Updated\n---\n# Updated\n",
    );
    const second = await compile();
    expect(readTree).toHaveBeenCalledTimes(2);
    expect(
      JSON.parse(second.routes["/docs/__farm_docs_data.json"]!.body).data.flatPages,
    ).toContainEqual(expect.objectContaining({ name: "Updated", url: "/docs/guide" }));
  });

  it("compiles pages with the docs config's MDX plugins", async () => {
    const { root, contentDir } = await createFixture();
    await fs.writeFile(
      path.join(root, "remark-note.mjs"),
      `export default function remarkNote(options) {
  return (tree) => {
    tree.children.push({ type: "paragraph", children: [{ type: "text", value: options.label }] });
  };
}`,
    );
    const manifest = await compileFarmDocsEdgeManifest(
      {
        entry: "docs",
        contentDir,
        mcp: false,
        telemetry: false,
        ai: { enabled: false },
        mdx: { remarkPlugins: [["./remark-note.mjs", { label: "edge-remark-ran" }]] },
      },
      { rootDir: root, clientEntry: "/farm-client.js", stylesheets: [] },
    );

    expect(manifest.routes["/docs/guide"]?.body).toContain("edge-remark-ran");
  });

  it("rejects runtime-only features instead of silently dropping them", async () => {
    const { root, contentDir } = await createFixture();

    await expect(
      compileFarmDocsEdgeManifest(
        { entry: "docs", contentDir, telemetry: false },
        { rootDir: root, clientEntry: "/farm-client.js", stylesheets: [] },
      ),
    ).rejects.toThrow("runtime-only docs features for an edge deployment: mcp");
  });
});
