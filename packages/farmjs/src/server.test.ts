import { Suspense, createElement } from "react";
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createDocsServer,
  createFarmDocsMultiRuntimeHandler,
  createFarmDocsRuntimeHandler,
  listFarmDocsPages,
  listFarmDocsRoutes,
} from "./server.js";
import { getFarmDocsIconSprite } from "./icon-sprite.js";
import { FARM_DOCS_NAVIGATION_HEADER, getFarmDocsPageDataPath } from "./runtime.js";

const config = {
  entry: "docs",
  nav: { title: "Farm Docs" },
  mcp: true,
  sitemap: true,
  robots: true,
  _preloadedContent: {
    "/docs/page.md": `---
title: Introduction
description: Build a Farm application.
---

# Introduction

Farm documentation content.`,
  },
};

describe("createDocsServer", () => {
  it("loads page data for the Farm React renderer", async () => {
    const server = createDocsServer(config);
    const page = await server.load({ pathname: "/docs" });

    expect(page).toMatchObject({
      title: "Introduction",
      description: "Build a Farm application.",
      descriptionInBody: false,
      url: "/docs",
    });
  });

  it("does not ask the client renderer to repeat an authored lead description", async () => {
    const server = createDocsServer({
      ...config,
      _preloadedContent: {
        "/docs/page.md": `---
title: Introduction
description: Build a Farm application.
---

# Introduction

Build a Farm application.

## Create an app`,
      },
    });

    const page = await server.load({ pathname: "/docs" });

    expect(page.description).toBe("Build a Farm application.");
    expect(page.descriptionInBody).toBe(true);
  });

  it("leaves the API reference path to the app when the reference is not configured", async () => {
    const server = createDocsServer(config);

    await expect(server.handle(new Request("https://farm.test/api-reference"))).resolves.toBeNull();
  });

  it("opens configured pixel-border navigation groups by default", async () => {
    const server = createDocsServer({
      ...config,
      theme: { name: "fumadocs-pixel-border" },
      navigation: {
        sidebar: [
          {
            label: "Start",
            children: [{ label: "Guide", slug: "guide" }],
          },
        ],
      },
      _preloadedContent: {
        "/docs/guide/page.md": "# Guide",
      },
    } as any);

    const page = await server.load({ pathname: "/docs/guide" });

    expect(page.tree.children[0]).toMatchObject({
      type: "folder",
      name: "Start",
      defaultOpen: true,
    });
  });

  it("keeps configured navigation groups open for flat sidebars", async () => {
    const server = createDocsServer({
      ...config,
      sidebar: { flat: true },
      navigation: {
        sidebar: [
          {
            label: "Start",
            children: [{ label: "Guide", slug: "guide" }],
          },
        ],
      },
      _preloadedContent: {
        "/docs/guide/page.md": "# Guide",
      },
    } as any);

    const page = await server.load({ pathname: "/docs/guide" });

    expect(page.tree.children[0]).toMatchObject({
      type: "folder",
      name: "Start",
      collapsible: false,
      defaultOpen: true,
    });
  });

  it("includes standalone Markdown pages and file-only folders in bundled navigation", async () => {
    const server = createDocsServer({
      ...config,
      ordering: [
        { slug: "capabilities" },
        { slug: "api", children: [{ slug: "v1" }, { slug: "v0-core" }] },
      ],
      _preloadedContent: {
        "/docs/page.md": config._preloadedContent["/docs/page.md"],
        "/docs/capabilities.md": `---\ntitle: Capabilities\n---\n# Capabilities`,
        "/docs/api/v0-core.md": `---\ntitle: v0 parity\n---\n# v0 parity`,
        "/docs/api/v1.md": `---\ntitle: API v1\n---\n# API v1`,
      },
    });

    const page = await server.load({ pathname: "/docs" });

    expect(page.tree.children).toMatchObject([
      { type: "page", name: "Introduction", url: "/docs" },
      { type: "page", name: "Capabilities", url: "/docs/capabilities" },
      {
        type: "folder",
        name: "Api",
        children: [
          { type: "page", name: "API v1", url: "/docs/api/v1" },
          { type: "page", name: "v0 parity", url: "/docs/api/v0-core" },
        ],
      },
    ]);
  });

  it("includes standalone Markdown pages and file-only folders in filesystem navigation", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farm-docs-flat-navigation-"));
    const contentDir = path.join(rootDir, "docs");

    try {
      mkdirSync(path.join(contentDir, "api"), { recursive: true });
      writeFileSync(path.join(contentDir, "page.md"), `---\ntitle: Introduction\n---\n# Intro`);
      writeFileSync(
        path.join(contentDir, "capabilities.md"),
        `---\ntitle: Capabilities\norder: 1\n---\n# Capabilities`,
      );
      writeFileSync(path.join(contentDir, "api", "v1.md"), `---\ntitle: API v1\n---\n# API v1`);

      const server = createDocsServer({
        entry: "docs",
        contentDir,
        rootDir,
        ordering: "numeric",
      });
      const page = await server.load({ pathname: "/docs" });

      expect(page.tree.children).toMatchObject([
        { type: "page", name: "Introduction", url: "/docs" },
        { type: "page", name: "Capabilities", url: "/docs/capabilities" },
        {
          type: "folder",
          name: "Api",
          children: [{ type: "page", name: "API v1", url: "/docs/api/v1" }],
        },
      ]);
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("reads navigation once when the content is immutable, and on every load otherwise", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farm-docs-immutable-navigation-"));
    const contentDir = path.join(rootDir, "docs");
    const names = async (server: ReturnType<typeof createDocsServer>) =>
      (await server.load({ pathname: "/docs" })).tree.children.map((node) => node.name);

    try {
      mkdirSync(contentDir, { recursive: true });
      writeFileSync(path.join(contentDir, "page.md"), `---\ntitle: Introduction\n---\n# Intro`);
      const production = createDocsServer({
        entry: "docs",
        contentDir,
        rootDir,
        _immutableContent: true,
      });
      const development = createDocsServer({ entry: "docs", contentDir, rootDir });
      expect(await names(production)).toEqual(["Introduction"]);
      expect(await names(development)).toEqual(["Introduction"]);

      writeFileSync(path.join(contentDir, "added.md"), `---\ntitle: Added\n---\n# Added`);

      // A production process serves the build it started with.
      expect(await names(production)).toEqual(["Introduction"]);
      // Development keeps picking up edits.
      expect(await names(development)).toEqual(["Introduction", "Added"]);
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("derives Edit on GitHub from the configured content directory", async () => {
    const server = createDocsServer({
      ...config,
      contentDir: "src/app/docs",
      github: "https://github.com/farming-labs/farm.js/",
      _preloadedContent: {
        "/src/app/docs/page.md": config._preloadedContent["/docs/page.md"],
      },
    });
    const page = await server.load({ pathname: "/docs" });

    expect(page.editOnGithub).toBe(
      "https://github.com/farming-labs/farm.js/edit/main/src/app/docs/page.md",
    );
  });

  it("prefixes Edit on GitHub with a monorepo directory", async () => {
    const server = createDocsServer({
      ...config,
      contentDir: "src/app/docs",
      github: {
        url: "https://github.com/farming-labs/farm.js",
        branch: "next",
        directory: "docs",
      },
      _preloadedContent: {
        "/src/app/docs/page.md": config._preloadedContent["/docs/page.md"],
      },
    });
    const page = await server.load({ pathname: "/docs" });

    expect(page.editOnGithub).toBe(
      "https://github.com/farming-labs/farm.js/edit/next/docs/src/app/docs/page.md",
    );
  });

  it("fills a github.editUrl template with the repo-relative source path", async () => {
    const server = createDocsServer({
      ...config,
      contentDir: "src/app/docs",
      github: {
        url: "https://github.com/farming-labs/farm.js",
        directory: "docs",
        editUrl: "https://github.dev/farming-labs/farm.js/blob/main/{path}",
      },
      _preloadedContent: {
        "/src/app/docs/page.md": config._preloadedContent["/docs/page.md"],
      },
    });
    const page = await server.load({ pathname: "/docs" });

    expect(page.editOnGithub).toBe(
      "https://github.dev/farming-labs/farm.js/blob/main/docs/src/app/docs/page.md",
    );
  });

  it("uses bundled Git dates instead of deployment file mtimes", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farm-docs-last-modified-"));
    const contentDir = path.join(rootDir, "docs");
    const pagePath = path.join(contentDir, "page.md");

    try {
      mkdirSync(contentDir, { recursive: true });
      writeFileSync(pagePath, "# Farm Docs\n");
      utimesSync(
        pagePath,
        new Date("2018-10-20T00:00:00.000Z"),
        new Date("2018-10-20T00:00:00.000Z"),
      );
      writeFileSync(
        path.join(contentDir, ".farm-docs-last-modified.json"),
        JSON.stringify({
          version: 1,
          pages: { "page.md": "2026-08-09T04:25:45+03:00" },
        }),
      );

      const server = createDocsServer({
        entry: "docs",
        contentDir,
        rootDir,
        nav: { title: "Farm Docs" },
        sitemap: true,
      });
      const page = await server.load({ pathname: "/docs" });
      const sitemap = await server.handle(new Request("https://farm.example/sitemap.xml"));

      expect(page.lastModified).toBe("August 9, 2026");
      expect(await sitemap?.text()).toContain("<lastmod>2026-08-09</lastmod>");
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("dates a page's agent.md from the bundled Git dates", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farm-docs-agent-last-modified-"));
    const contentDir = path.join(rootDir, "docs");
    const guideDir = path.join(contentDir, "guide");
    const deployedFileTime = new Date("2018-10-20T01:46:40.000Z");

    try {
      mkdirSync(guideDir, { recursive: true });
      writeFileSync(path.join(contentDir, "page.md"), "# Farm Docs\n");
      writeFileSync(path.join(guideDir, "page.md"), "---\ntitle: Guide\n---\n\n# Guide\n");
      writeFileSync(path.join(guideDir, "agent.md"), "# Guide for agents\n");
      for (const file of ["page.md", "guide/page.md", "guide/agent.md"]) {
        utimesSync(path.join(contentDir, file), deployedFileTime, deployedFileTime);
      }
      writeFileSync(
        path.join(contentDir, ".farm-docs-last-modified.json"),
        JSON.stringify({
          version: 1,
          pages: {
            "page.md": "2026-08-09T04:25:45+03:00",
            "guide/page.md": "2026-08-09T04:25:45+03:00",
            "guide/agent.md": "2026-11-30T14:27:57-08:00",
          },
        }),
      );

      const server = createDocsServer({
        entry: "docs",
        contentDir,
        rootDir,
        nav: { title: "Docs" },
      });
      const markdown = await server.handle(new Request("https://farm.example/docs/guide.md"));
      const text = await markdown!.text();

      // The frontmatter dates the page; the header dates the agent document it serves.
      expect(text).toContain("# Guide for agents");
      expect(text).toContain('last_updated: "2026-08-09"');
      expect(markdown!.headers.get("Last-Modified")).toBe("Mon, 30 Nov 2026 22:27:57 GMT");
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("leaves pages a shallow clone cannot date without a date", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farm-docs-unknown-last-modified-"));
    const contentDir = path.join(rootDir, "docs");
    const guideDir = path.join(contentDir, "guide");
    const deployedFileTime = new Date("2018-10-20T01:46:40.000Z");

    try {
      mkdirSync(guideDir, { recursive: true });
      writeFileSync(path.join(contentDir, "page.md"), "# Farm Docs\n");
      writeFileSync(path.join(guideDir, "page.md"), "---\ntitle: Guide\n---\n\n# Guide\n");
      writeFileSync(path.join(guideDir, "agent.md"), "# Guide for agents\n");
      for (const file of ["page.md", "guide/page.md", "guide/agent.md"]) {
        utimesSync(path.join(contentDir, file), deployedFileTime, deployedFileTime);
      }
      writeFileSync(
        path.join(contentDir, ".farm-docs-last-modified.json"),
        JSON.stringify({
          version: 1,
          pages: { "page.md": "2026-08-09T04:25:45+03:00" },
          unknown: ["guide/page.md", "guide/agent.md"],
        }),
      );

      const server = createDocsServer({
        entry: "docs",
        contentDir,
        rootDir,
        nav: { title: "Docs" },
        sitemap: true,
      });
      const page = await server.load({ pathname: "/docs/guide" });
      const markdown = await server.handle(new Request("https://farm.example/docs/guide.md"));
      const text = await markdown!.text();
      const sitemap = await (
        await server.handle(new Request("https://farm.example/sitemap.xml"))
      )?.text();

      expect(page.lastModified).toBeUndefined();
      expect(page.structuredData).not.toContain("dateModified");
      expect(text).toContain("# Guide for agents");
      expect(text).not.toContain("last_updated");
      expect(markdown!.headers.get("Last-Modified")).toBeNull();
      expect(sitemap).toContain("<lastmod>2026-08-09</lastmod>");
      expect(sitemap).not.toContain("2018-10-20");
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("serves bundled root agent documents when the project files are absent", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farmjs-root-documents-"));
    try {
      const server = createDocsServer({
        ...config,
        rootDir,
        _preloadedRootDocuments: {
          "skill.md":
            "---\nname: site\ndescription: Use this site through its docs.\n---\n\n# Site skill\n",
          "AGENTS.md": "# Site agents\n",
        },
      });

      const skill = await server.handle(new Request("https://farm.example/skill.md"));
      expect(await skill?.text()).toContain("# Site skill");

      const agents = await server.handle(new Request("https://farm.example/AGENTS.md"));
      expect(await agents?.text()).toContain("# Site agents");
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("keeps server file paths out of agent search, trust, and MCP output", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farm-docs-server-paths-"));
    const contentDir = path.join(rootDir, "farm-docs-content");
    try {
      mkdirSync(path.join(contentDir, "routing"), { recursive: true });
      writeFileSync(
        path.join(contentDir, "page.md"),
        "---\ntitle: Introduction\n---\n\n# Introduction\n\nFarm routing basics.\n",
      );
      writeFileSync(
        path.join(contentDir, "routing", "page.md"),
        "---\ntitle: Routing\n---\n\n# Routing\n\nFile based routing for Farm apps.\n",
      );
      const server = createDocsServer({
        entry: "docs",
        contentDir,
        rootDir,
        nav: { title: "Farm Docs" },
        mcp: true,
        agent: { okf: true },
      } as any);

      async function mcp(id: number, name: string, args: Record<string, unknown>) {
        const response = await server.handle(
          new Request("https://farm.example/api/docs/mcp", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
              "mcp-protocol-version": "2025-06-18",
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id,
              method: "tools/call",
              params: { name, arguments: args },
            }),
          }),
        );
        return (await response?.text()) ?? "";
      }

      const structured = await server.handle(
        new Request(
          "https://farm.example/api/docs?query=routing&audience=agent&response=structured",
        ),
      );
      const structuredBody = (await structured?.text()) ?? "";
      expect(structuredBody).toContain('"id":"routing/page.md"');

      const outputs = [
        structuredBody,
        await (await server.handle(
          new Request("https://farm.example/api/docs?query=routing"),
        ))!.text(),
        await mcp(1, "search_docs", { query: "routing" }),
        await mcp(2, "list_pages", {}),
        await mcp(3, "read_page", { path: "/docs/routing" }),
        await mcp(4, "get_trust_metadata", {}),
        await mcp(5, "get_context", { query: "routing" }),
        await (await server.handle(new Request("https://farm.example/llms-full.txt")))!.text(),
        await (await server.handle(new Request("https://farm.example/docs/routing.md")))!.text(),
      ];
      expect(outputs[2]).toContain("/docs/routing");
      expect(outputs[5]).toContain('"id":"routing/page.md"');
      for (const output of outputs) {
        expect(output).not.toContain('"isError":true');
        expect(output).not.toContain(rootDir.replace(/\\/g, "/"));
        expect(output).not.toContain(JSON.stringify(rootDir).slice(1, -1));
      }
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("handles docs endpoints and falls through for application routes", async () => {
    const server = createDocsServer(config);

    const search = await server.handle(
      new Request("https://farm.example/api/docs?query=documentation"),
    );
    expect(search?.status).toBe(200);
    expect(await search?.text()).toContain("Introduction");

    const markdown = await server.handle(new Request("https://farm.example/docs.md"));
    expect(markdown?.headers.get("content-type")).toContain("text/markdown");
    expect(await markdown?.text()).toContain("Farm documentation content.");

    const applicationRoute = await server.handle(new Request("https://farm.example/dashboard"));
    expect(applicationRoute).toBeNull();
  });

  it.each([
    ["/AGENT.md", "/AGENTS.md"],
    ["/.well-known/AGENT.md", "/AGENTS.md"],
    ["/.well-known/llms.txt", "/llms.txt"],
    ["/.well-known/llms-full.txt", "/llms-full.txt"],
  ])(
    "serves the advertised %s alias with canonical GET and HEAD metadata",
    async (alias, canonical) => {
      const server = createDocsServer(config);
      const expected = await server.handle(new Request(`https://farm.example${canonical}`));
      const response = await server.handle(new Request(`https://farm.example${alias}`));
      expect(response?.status).toBe(200);
      expect(await response?.text()).toBe(await expected?.text());
      expect(response?.headers.get("content-type")).toBe(expected?.headers.get("content-type"));
      const head = await server.handle(
        new Request(`https://farm.example${alias}`, { method: "HEAD" }),
      );
      expect(head?.status).toBe(200);
      expect(await head?.text()).toBe("");
      expect(head?.headers.get("etag")).toBe(response?.headers.get("etag"));
    },
  );

  it("serves legacy skill files advertised by the skills index", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farm-docs-legacy-skills-"));
    try {
      mkdirSync(path.join(rootDir, "skills/demo/references"), { recursive: true });
      writeFileSync(
        path.join(rootDir, "skills/demo/SKILL.md"),
        "---\nname: demo\ndescription: Build a demo app.\n---\n\n# Demo\n",
      );
      writeFileSync(
        path.join(rootDir, "skills/demo/references/setup.md"),
        "# Setup\nUse the demo.\n",
      );
      const server = createDocsServer({ ...config, rootDir, agent: { skills: "./skills" } });
      const index = await server.handle(
        new Request("https://farm.example/.well-known/skills/index.json"),
      );
      const { skills } = (await index!.json()) as {
        skills: Array<{ name: string; files: string[] }>;
      };
      expect(skills.find(({ name }) => name === "demo")?.files).toContain("references/setup.md");
      for (const skill of skills) {
        for (const file of skill.files) {
          const legacyUrl = `https://farm.example/.well-known/skills/${skill.name}/${file}`;
          const canonical = await server.handle(
            new Request(`https://farm.example/.well-known/agent-skills/${skill.name}/${file}`),
          );
          const response = await server.handle(new Request(legacyUrl));
          expect(response?.status).toBe(200);
          expect(await response?.text()).toBe(await canonical?.text());
          const head = await server.handle(new Request(legacyUrl, { method: "HEAD" }));
          expect(head?.headers.get("etag")).toBe(response?.headers.get("etag"));
          expect(await head?.text()).toBe("");
        }
      }
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("reports the app's package.json version as the MCP server version", async () => {
    async function initialize(server: ReturnType<typeof createDocsServer>) {
      const response = await server.handle(
        new Request("https://farm.example/api/docs/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: {
              protocolVersion: "2025-06-18",
              capabilities: {},
              clientInfo: { name: "test", version: "1.0.0" },
            },
          }),
        }),
      );
      const body = (await response?.text()) ?? "";
      const payload = body.trim().startsWith("{")
        ? body
        : body
            .split("\n")
            .find((line) => line.startsWith("data:"))
            ?.slice("data:".length);
      return JSON.parse(payload ?? "null")?.result?.serverInfo as
        | { name: string; version: string }
        | undefined;
    }

    const rootDir = mkdtempSync(path.join(tmpdir(), "farmjs-mcp-version-"));
    try {
      writeFileSync(
        path.join(rootDir, "package.json"),
        JSON.stringify({ name: "farm-site", version: "2.7.1" }),
      );
      expect(await initialize(createDocsServer({ ...config, rootDir }))).toEqual(
        expect.objectContaining({ name: "Farm Docs", version: "2.7.1" }),
      );
      expect(
        await initialize(createDocsServer({ ...config, rootDir, mcp: { version: "9.0.0" } })),
      ).toEqual(expect.objectContaining({ version: "9.0.0" }));
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }

    const missingRoot = mkdtempSync(path.join(tmpdir(), "farmjs-mcp-version-missing-"));
    try {
      expect(await initialize(createDocsServer({ ...config, rootDir: missingRoot }))).toEqual(
        expect.objectContaining({ version: "0.0.0" }),
      );
    } finally {
      rmSync(missingRoot, { recursive: true, force: true });
    }
  });

  it("serves an MCP server card below each public MCP endpoint", async () => {
    const server = createDocsServer({ ...config, mcp: { version: "3.0.0" } });

    for (const endpoint of ["/api/docs/mcp", "/mcp", "/.well-known/mcp"]) {
      const response = await server.handle(
        new Request(`https://farm.example${endpoint}/server-card`),
      );
      expect(response?.status).toBe(200);
      expect(response?.headers.get("content-type")).toContain("application/mcp-server-card+json");
      expect(await response?.json()).toMatchObject({
        name: "example.farm/docs",
        title: "Farm Docs",
        version: "3.0.0",
        websiteUrl: "https://farm.example/docs",
        remotes: [{ type: "streamable-http", url: `https://farm.example${endpoint}` }],
      });
    }

    expect(
      await server.handle(new Request("https://farm.example/dashboard/server-card")),
    ).toBeNull();
    const disabled = await createDocsServer({ ...config, mcp: false }).handle(
      new Request("https://farm.example/api/docs/mcp/server-card"),
    );
    expect(disabled?.headers.get("content-type") ?? "").not.toContain("mcp-server-card");
  });

  it("links an existing OpenAPI document in the API catalog without apiReference", async () => {
    const server = createDocsServer({
      ...config,
      docsPath: "/docs",
      llmsTxt: { enabled: true, siteTitle: "Farm Docs" },
      agent: { apiCatalog: { openapi: "/openapi.json" } },
    });
    const response = await server.handle(
      new Request("https://farm.example/.well-known/api-catalog"),
    );
    const catalog = (await response?.json()) as {
      linkset: Array<{
        anchor: string;
        item?: Array<{ href: string }>;
        "service-desc"?: Array<{ href: string; type?: string }>;
      }>;
    };
    const root = catalog.linkset.find((context) => context.anchor === "https://farm.example/");

    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toContain("application/linkset+json");
    expect(catalog.linkset[0]?.item?.map(({ href }) => href)).toContain("https://farm.example/");
    expect(root?.["service-desc"]).toEqual([
      expect.objectContaining({
        href: "https://farm.example/openapi.json",
        type: "application/vnd.oai.openapi+json",
      }),
    ]);
    expect(JSON.stringify(catalog)).not.toContain("format=openapi");
    expect(await server.handle(new Request("https://farm.example/api-reference"))).toBeNull();
  });

  it("dispatches public MCP aliases through the wrapper", async () => {
    const server = createDocsServer(config);
    const response = await server.handle(
      new Request("https://farm.example/.well-known/mcp", {
        method: "OPTIONS",
        headers: { Origin: "https://farm.example" },
      }),
    );

    expect(response?.status).toBeLessThan(500);
    expect(response).not.toBeNull();
  });
});

describe("createFarmDocsRuntimeHandler", () => {
  it("keeps a page a path guard covers off every surface that skips the guard", async () => {
    const guardedConfig = {
      ...config,
      llmsTxt: true,
      _preloadedContent: {
        ...config._preloadedContent,
        "/docs/secret/page.md":
          "---\ntitle: Launch plan\n---\n\n# Launch plan\n\nThe launch codes are guarded.",
      },
    };
    const guardsPage = (pathname: string) =>
      pathname === "/docs/secret" || pathname.startsWith("/docs/secret/");
    const request = (pathname: string, init?: RequestInit) =>
      new Request(`https://farm.example${pathname}`, init);
    async function text(
      handler: (request: Request) => Promise<Response | null>,
      pathname: string,
      init?: RequestInit,
    ) {
      const response = await handler(request(pathname, init));
      return response ? `${response.status} ${await response.text()}` : "unhandled";
    }
    async function mcp(
      handler: (request: Request) => Promise<Response | null>,
      name: string,
      args: Record<string, unknown>,
    ) {
      return text(handler, "/api/docs/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
    }

    // Without Farm's guard check, every surface lists the page, as before.
    const open = createFarmDocsRuntimeHandler(guardedConfig);
    expect(await text(open, "/llms-full.txt")).toContain("launch codes");

    const handler = createFarmDocsRuntimeHandler(guardedConfig, { isPathGuarded: guardsPage });
    const anonymous = [
      await text(handler, "/api/docs?query=launch"),
      await text(handler, "/llms.txt"),
      await text(handler, "/llms-full.txt"),
      await text(handler, "/sitemap.xml"),
      // The guard covers /docs/secret, not /docs/secret.md or the docs API.
      await text(handler, "/docs/secret.md"),
      await text(handler, "/api/docs?format=markdown&path=secret"),
      await mcp(handler, "search_docs", { query: "launch" }),
      await mcp(handler, "list_pages", {}),
      await mcp(handler, "read_page", { path: "/docs/secret" }),
    ];
    const readGuardedPage = anonymous.pop()!;
    for (const output of anonymous) {
      expect(output).not.toContain("launch codes");
      expect(output).not.toContain("/docs/secret");
    }
    // MCP answers as it does for a page that does not exist.
    expect(readGuardedPage).not.toContain("launch codes");
    expect(readGuardedPage.replace("/docs/secret", "/docs/missing")).toBe(
      await mcp(handler, "read_page", { path: "/docs/missing" }),
    );
    // The public page is still everywhere.
    expect(anonymous[2]).toContain("Farm documentation content.");

    // At its own URL the guard ran, so the page answers, Markdown included.
    expect(await text(handler, "/docs/secret", { headers: { accept: "text/markdown" } })).toContain(
      "launch codes",
    );
    // A guard that also covers the .md URL lets that URL answer too.
    const coversMarkdown = createFarmDocsRuntimeHandler(guardedConfig, {
      isPathGuarded: (pathname) => guardsPage(pathname) || pathname === "/docs/secret.md",
    });
    expect(await text(coversMarkdown, "/docs/secret.md")).toContain("launch codes");
    // The page's navigation data answers only where the guard runs too: a guard on the page's
    // own URL alone leaves the data URL unguarded, so it answers as a missing page.
    const pageOnly = createFarmDocsRuntimeHandler(guardedConfig, {
      isPathGuarded: (pathname) => pathname === "/docs/secret",
    });
    expect(await text(pageOnly, "/docs/secret/__farm_docs_data.json")).toBe(
      await text(pageOnly, "/docs/missing/__farm_docs_data.json"),
    );
    expect(await text(handler, "/docs/secret/__farm_docs_data.json")).toMatch(
      /^200 .*"url":"\/docs\/secret"/,
    );
  });

  it("lists the docs MCP endpoint with the host's AI catalog", () => {
    const registered: unknown[] = [];
    createFarmDocsRuntimeHandler(
      { ...config, mcp: { version: "3.0.0" } },
      {
        registerMCPServer: (server) => {
          registered.push(server);
          return () => {};
        },
      },
    );
    expect(registered).toEqual([
      expect.objectContaining({ name: "Farm Docs", version: "3.0.0", path: "/api/docs/mcp" }),
    ]);

    const disabled: unknown[] = [];
    createFarmDocsRuntimeHandler(
      { ...config, mcp: false },
      {
        registerMCPServer: (server) => {
          disabled.push(server);
          return () => {};
        },
      },
    );
    expect(disabled).toEqual([]);

    // A host that rejects the entry leaves the docs runtime working.
    expect(() =>
      createFarmDocsRuntimeHandler(config, {
        registerMCPServer: () => {
          throw new TypeError("rejected");
        },
      }),
    ).not.toThrow();
  });

  it("renders pages with a docs UI written for another renderer", async () => {
    const prepared: string[] = [];
    const handler = createFarmDocsRuntimeHandler(config, {
      loadUIModule: async () => ({
        async loadFarmDocsPageModule(data) {
          prepared.push(data.url);
        },
        renderFarmDocsPage: ({ data }) => `<main class="leaf-docs">${data.title}</main>`,
        hydrateFarmDocs: () => undefined,
      }),
      // A host passes both loaders only when the UI is React's; loadUIModule wins.
      loadReactModule: async () => {
        throw new Error("The React loader must not run when the host passes loadUIModule.");
      },
    });

    const response = await handler(new Request("https://farm.example/docs"));
    const html = await response!.text();
    expect(response!.status).toBe(200);
    expect(html).toMatch(/<div id="farm-docs-root"[^>]*><main class="leaf-docs">[^<]+<\/main>/);
    expect(prepared).toEqual(["/docs"]);
  });

  it("passes the app's renderer to a docs UI that renders with it", async () => {
    const renderer = {
      name: "test",
      createElement: (type: unknown, _props: unknown, ...children: unknown[]) => ({
        type,
        children,
      }),
      renderToString: (element: unknown) => {
        const { type, children } = element as { type: string; children: unknown[] };
        return `<${type}>${children.join("")}</${type}>`;
      },
    };
    const handler = createFarmDocsRuntimeHandler(config, {
      loadUIModule: async () => ({
        renderFarmDocsPage: (input) =>
          input.renderer!.renderToString(
            input.renderer!.createElement("main", null, input.data.title),
          ),
        hydrateFarmDocs: () => undefined,
      }),
      loadRenderer: async () => renderer,
    });

    const html = await (await handler(new Request("https://farm.example/docs")))!.text();
    expect(html).toMatch(/<div id="farm-docs-root"[^>]*><main>Introduction<\/main>/);
  });

  it("writes the app renderer's hydration script into the head, before the client entry", async () => {
    const script = "<script>window._$HY={events:[],completed:new WeakSet(),r:{}}</script>";
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadUIModule: async () => ({
        renderFarmDocsPage: () => "<main>Introduction</main>",
        hydrateFarmDocs: () => undefined,
      }),
      loadRenderer: async () => ({
        name: "solid",
        createElement: () => null,
        renderToString: () => "",
        generateHydrationScript: () => script,
      }),
    });

    const html = await (await handler(new Request("https://farm.example/docs")))!.text();
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain(script);
    expect(html.indexOf(script)).toBeLessThan(html.indexOf('src="/farm-client.js"'));
  });

  it("names Solid's root render id on the docs root, so Solid does not guess it", async () => {
    const render = (name: string) =>
      createFarmDocsRuntimeHandler(config, {
        loadUIModule: async () => ({
          renderFarmDocsPage: () => "<main>Introduction</main>",
          hydrateFarmDocs: () => undefined,
        }),
        loadRenderer: async () => ({ name, createElement: () => null, renderToString: () => "" }),
      })(new Request("https://farm.example/docs")).then((response) => response!.text());

    expect(await render("solid")).toContain(
      '<div id="farm-docs-root" data-farm-solid-render-id=""><main>Introduction</main>',
    );
    expect(await render("vue")).not.toContain("data-farm-solid-render-id");
  });

  it("says what a docs UI module must export when it renders nothing", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      loadUIModule: async () => ({ hydrateFarmDocs: () => undefined }),
    });

    await expect(handler(new Request("https://farm.example/docs"))).rejects.toThrow(
      "The docs UI module exports neither renderFarmDocsPage() nor a FarmDocsPage component.",
    );
  });

  it("builds a rendered page's response with the host's createHtmlResponse", async () => {
    const built: { html: string; init: ResponseInit }[] = [];
    const handler = createFarmDocsRuntimeHandler(config, {
      loadReactModule: async () => ({
        FarmDocsPage: () => createElement("main", null, "Owned page"),
      }),
      createHtmlResponse: (html, init) => {
        built.push({ html, init });
        return new Response(html, init);
      },
    });

    const response = await handler(new Request("https://farm.example/docs"));
    const html = await response!.text();
    expect(html).toContain("Owned page");
    expect(built).toHaveLength(1);
    expect(built[0]!.html).toBe(html);
    expect(response!.headers.get("x-farm-docs-adapter")).toBe("@farming-labs/farmjs");
    expect(response!.headers.get("content-type")).toBe("text/html; charset=utf-8");

    // A HEAD request has no body to hand over; a host without the option gets a plain Response.
    const head = await handler(new Request("https://farm.example/docs", { method: "HEAD" }));
    expect(head!.status).toBe(200);
    expect(await head!.text()).toBe("");
    expect(built).toHaveLength(1);
    const plain = createFarmDocsRuntimeHandler(config, {
      loadReactModule: async () => ({
        FarmDocsPage: () => createElement("main", null, "Plain page"),
      }),
    });
    expect(await (await plain(new Request("https://farm.example/docs")))!.text()).toContain(
      "Plain page",
    );
  });

  it("merges a theme's config defaults under the options Farm passes in", async () => {
    const rendered: unknown[] = [];
    const handler = createFarmDocsRuntimeHandler(
      {
        ...config,
        theme: {
          name: "assistant-ui",
          configDefaults: {
            breadcrumb: false,
            pageActions: { copyMarkdown: true, openDocs: true },
          },
        },
        pageActions: { openDocs: false },
      },
      {
        loadReactModule: async () => ({
          FarmDocsPage: ({ config: pageConfig }) => {
            rendered.push(pageConfig);
            return createElement("main");
          },
        }),
      },
    );
    const html = await (await handler(new Request("https://farm.example/docs")))!.text();
    const adapter = JSON.parse(
      html.match(/window\.__FARM_DOCS_ADAPTER__=(.*?);<\/script>/)![1]!,
    ) as { config: Record<string, unknown> };

    expect(rendered).toEqual([
      expect.objectContaining({
        breadcrumb: false,
        pageActions: { copyMarkdown: true, openDocs: false },
      }),
    ]);
    expect(adapter.config).toMatchObject({
      breadcrumb: false,
      pageActions: { copyMarkdown: true, openDocs: false },
    });
  });

  describe("document head metadata", () => {
    const render = async (
      overrides: Record<string, unknown>,
      options: { url?: string; immutableContent?: boolean } = {},
    ) => {
      const handler = createFarmDocsRuntimeHandler(
        { ...config, metadata: { titleTemplate: "%s – Farm Docs" }, ...overrides },
        {
          clientEntry: "/farm-client.js",
          immutableContent: options.immutableContent,
          loadReactModule: async () => ({
            FarmDocsPage: ({ data }) => createElement("main", null, data.title),
          }),
        },
      );
      return {
        handler,
        html: await (await handler(
          new Request(options.url ?? "https://farm.example/docs"),
        ))!.text(),
      };
    };

    it("hands nav links to the browser in the serializable config", async () => {
      const links = [{ label: "GitHub", href: "https://github.com/acme/acme", external: true }];
      const { html } = await render({ nav: { title: "Farm Docs", links } });
      const adapter = JSON.parse(
        html.match(/window\.__FARM_DOCS_ADAPTER__=(.*?);<\/script>/)![1]!,
      ) as { config: { nav: unknown }; configModule?: boolean };

      expect(adapter.config.nav).toEqual({ title: "Farm Docs", links });
      expect(adapter.configModule).toBeUndefined();
    });

    it("keeps credentials out of the page's config", async () => {
      const { html } = await render({
        apiKey: "secret-root-key",
        search: {
          provider: "algolia",
          appId: "APPID",
          indexName: "docs",
          searchApiKey: "secret-algolia-search-key",
          adminApiKey: "secret-algolia-admin-key",
        },
        ai: {
          enabled: true,
          apiKey: "secret-ai-key",
          providers: { groq: { baseUrl: "https://groq.example/v1", apiKey: "secret-groq-key" } },
        },
        agent: { compact: { apiKey: "secret-compact-key" } },
        codeBlocks: {
          validate: { planner: { provider: "llm", apiKey: "secret-planner-key" } },
        },
      });
      const adapter = JSON.parse(
        html.match(/window\.__FARM_DOCS_ADAPTER__=(.*?);<\/script>/)![1]!,
      ) as { config: Record<string, any> };

      expect(html).not.toContain("secret-");
      expect(adapter.config.search).toEqual({
        provider: "algolia",
        appId: "APPID",
        indexName: "docs",
      });
      expect(adapter.config.ai).toEqual({
        enabled: true,
        providers: { groq: { baseUrl: "https://groq.example/v1" } },
      });
    });

    it("leaves the icons to the config module when Farm marks them as the module's", async () => {
      const icons = { book: "<path d='M0 0'/>" };
      const onFeedback = () => undefined;
      const marked = (moduleIcons: unknown) => ({
        icons,
        feedback: { onFeedback },
        [Symbol.for("farm.docs.configModuleValues")]: { icons: moduleIcons, feedback: {} },
      });
      const read = (html: string) =>
        JSON.parse(html.match(/window\.__FARM_DOCS_ADAPTER__=(.*?);<\/script>/)![1]!) as {
          config: { icons?: unknown };
          configModule?: boolean;
          configFromModule?: string[];
        };

      // The browser imports the module for onFeedback anyway, and the icons are its own.
      const fromModule = read((await render(marked(icons))).html);
      expect(fromModule.configModule).toBe(true);
      expect(fromModule.configFromModule).toEqual(["icons"]);
      expect(fromModule.config).not.toHaveProperty("icons");

      // farm.config replaced the module's icons, so the module does not have the page's.
      const overridden = read((await render(marked({ book: "<path/>" }))).html);
      expect(overridden.config.icons).toEqual(icons);
      expect(overridden.configFromModule).toBeUndefined();

      // Nothing else needs the module, so the page does not make the browser import it.
      const { html } = await render({
        icons,
        [Symbol.for("farm.docs.configModuleValues")]: { icons },
      });
      expect(read(html).config.icons).toEqual(icons);
      expect(read(html).configModule).toBeUndefined();

      // A Farm release that does not mark the module's values keeps them inline.
      const unmarked = read((await render({ icons, feedback: { onFeedback } })).html);
      expect(unmarked.config.icons).toEqual(icons);
      expect(unmarked.configFromModule).toBeUndefined();
    });

    it("applies the title template and the og endpoint's per-page card", async () => {
      const { html } = await render({
        og: { enabled: true, type: "dynamic", endpoint: "/api/og" },
      });
      const card =
        "https://farm.example/api/og?title=Introduction&amp;description=Build+a+Farm+application.";

      expect(html).toContain("<title>Introduction – Farm Docs</title>");
      expect(html).toContain('<meta property="og:title" content="Introduction">');
      expect(html).toContain(`<meta property="og:image" content="${card}">`);
      expect(html).toContain('<meta property="og:image:width" content="1200">');
      expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
      expect(html).toContain(`<meta name="twitter:image" content="${card}">`);
    });

    it("prefers the page's own Open Graph image over the endpoint", async () => {
      const { html } = await render({
        og: { enabled: true, type: "dynamic", endpoint: "/api/og" },
        _preloadedContent: {
          "/docs/page.md": `---
title: Introduction
openGraph:
  images:
    - url: /cards/intro.png
---
# Introduction`,
        },
      });

      expect(html).toContain(
        '<meta property="og:image" content="https://farm.example/cards/intro.png">',
      );
      expect(html).toContain(
        '<meta name="twitter:image" content="https://farm.example/cards/intro.png">',
      );
      expect(html).not.toContain("/api/og?title=");
    });

    it("renders no social tags when og is disabled", async () => {
      const { html } = await render({ og: { enabled: false, endpoint: "/api/og" } });

      expect(html).toContain("<title>Introduction – Farm Docs</title>");
      expect(html).not.toContain("og:");
      expect(html).not.toContain("twitter:");
    });

    it("puts each request's origin in cached social card URLs", async () => {
      const { handler, html } = await render(
        { og: { enabled: true, type: "dynamic", endpoint: "/api/og" } },
        { immutableContent: true },
      );
      const second = await (await handler(new Request("https://docs.example/docs")))!.text();

      expect(html).toContain('content="https://farm.example/api/og?title=Introduction');
      expect(second).toContain('content="https://docs.example/api/og?title=Introduction');
      expect(second).not.toContain("farm.example");
    });

    it("sends the templated title with client-side navigation data", async () => {
      const { handler } = await render({});
      const response = await handler(
        new Request("https://farm.example/docs", {
          headers: { Accept: "application/json", [FARM_DOCS_NAVIGATION_HEADER]: "1" },
        }),
      );

      expect(await response?.json()).toMatchObject({
        data: { title: "Introduction", documentTitle: "Introduction – Farm Docs" },
      });
    });
  });

  it("returns page data for client-side documentation navigation", async () => {
    const handler = createFarmDocsRuntimeHandler(
      {
        ...config,
        _preloadedContent: {
          ...config._preloadedContent,
          "/docs/guides.md": `---\ntitle: Guides\n---\n# Guides`,
        },
      },
      {
        clientEntry: "/farm-client.js",
        loadReactModule: async () => ({
          FarmDocsPage: ({ data }) => createElement("main", null, data.title),
        }),
      },
    );

    const response = await handler(
      new Request("https://farm.example/docs/guides", {
        headers: {
          Accept: "application/json",
          [FARM_DOCS_NAVIGATION_HEADER]: "1",
        },
      }),
    );
    const payload = await response?.json();

    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toContain("application/json");
    expect(response?.headers.get("cache-control")).toBe("no-store");
    expect(payload).toMatchObject({
      data: {
        title: "Guides",
        url: "/docs/guides",
        sourcePath: "/docs/guides.md",
      },
    });
  });

  it("answers a page's navigation data at a URL a build can write as a file", async () => {
    const handler = createFarmDocsRuntimeHandler(
      {
        ...config,
        _preloadedContent: {
          ...config._preloadedContent,
          "/docs/guides.md": `---\ntitle: Guides\n---\n# Guides`,
        },
      },
      {
        clientEntry: "/farm-client.js",
        loadReactModule: async () => ({
          FarmDocsPage: ({ data }) => createElement("main", null, data.title),
        }),
      },
    );

    expect(getFarmDocsPageDataPath("/docs/guides")).toBe("/docs/guides/__farm_docs_data.json");
    expect(getFarmDocsPageDataPath("/")).toBe("/__farm_docs_data.json");

    const response = await handler(
      new Request(`https://farm.example${getFarmDocsPageDataPath("/docs/guides")}`),
    );
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toContain("application/json");
    // Unlike the header-selected answer at the page's URL, it can be cached by URL.
    expect(response?.headers.get("cache-control")).toBe(
      "public, s-maxage=60, stale-while-revalidate=300",
    );
    expect(response?.headers.get("vary")).toBeNull();
    // The same data the page's own URL answers to a navigation request.
    const viaHeader = await handler(
      new Request("https://farm.example/docs/guides", {
        headers: { Accept: "application/json", [FARM_DOCS_NAVIGATION_HEADER]: "1" },
      }),
    );
    expect(await response?.json()).toEqual(await viaHeader?.json());

    const head = await handler(
      new Request("https://farm.example/docs/guides/__farm_docs_data.json", { method: "HEAD" }),
    );
    expect(head?.status).toBe(200);
    expect(await head?.text()).toBe("");

    const missing = await handler(
      new Request("https://farm.example/docs/missing/__farm_docs_data.json"),
    );
    expect(missing?.status).toBe(404);
    // Outside the docs, the name means nothing to the docs runtime.
    expect(
      await handler(new Request("https://farm.example/blog/__farm_docs_data.json")),
    ).toBeNull();
  });

  it("keeps a page's Markdown source out of the browser's page data", async () => {
    const source = "Only the server reads this sentence.";
    const rendered: unknown[] = [];
    const handler = createFarmDocsRuntimeHandler(
      {
        ...config,
        _preloadedContent: {
          ...config._preloadedContent,
          "/docs/guides.md": `---\ntitle: Guides\n---\n# Guides\n\n${source}`,
        },
      },
      {
        clientEntry: "/farm-client.js",
        loadReactModule: async () => ({
          FarmDocsPage: ({ data }) => {
            rendered.push(data);
            return createElement("main", null, data.title);
          },
        }),
      },
    );

    const html = await (await handler(new Request("https://farm.example/docs/guides")))!.text();
    const navigation = await (await handler(
      new Request("https://farm.example/docs/guides", {
        headers: { Accept: "application/json", [FARM_DOCS_NAVIGATION_HEADER]: "1" },
      }),
    ))!.json();

    // The server render and the browser hydrate from the same data, so they agree.
    expect(rendered).toHaveLength(1);
    expect(rendered[0]).not.toHaveProperty("rawContent");
    expect(html).toContain('"title":"Guides"');
    expect(html).not.toContain(source);
    expect(navigation.data).toMatchObject({ title: "Guides", url: "/docs/guides" });
    expect(navigation.data).not.toHaveProperty("rawContent");
    // Markdown readers still get the source from the page's .md URL.
    const markdown = await (await handler(
      new Request("https://farm.example/docs/guides.md"),
    ))!.text();
    expect(markdown).toContain(source);
  });

  it("loads a page's compiled Markdown before rendering it", async () => {
    const loaded: string[] = [];
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        async loadFarmDocsPageModule(data) {
          await Promise.resolve();
          loaded.push(data.sourcePath);
        },
        // Renders only what was loaded first, the way the adapter's page does.
        FarmDocsPage: ({ data }) =>
          createElement("main", null, loaded.includes(data.sourcePath) ? data.title : "missing"),
      }),
    });

    const response = await handler(new Request("https://farm.example/docs"));
    const html = await response?.text();

    expect(response?.status).toBe(200);
    expect(loaded).toHaveLength(1);
    expect(html).toContain("<main>");
    expect(html).not.toContain("missing");
  });

  it("renders a large page boundary once, in place", async () => {
    // The docs layout wraps the page in a Suspense boundary whose fallback is
    // the page itself. React outlines completed boundaries over 12.8 KB unless
    // told otherwise, which sent the page twice.
    const paragraph = "Farm documentation content that fills the page. ".repeat(20);
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        FarmDocsPage: () => {
          const page = createElement(
            "article",
            null,
            Array.from({ length: 40 }, (_, index) =>
              createElement("p", { key: index }, `${index} ${paragraph}`),
            ),
          );
          // Nested like the layout's page boundary; React flushes a root-level
          // boundary in place regardless.
          return createElement("main", null, createElement(Suspense, { fallback: page }, page));
        },
      }),
    });

    const response = await handler(new Request("https://farm.example/docs"));
    const html = (await response?.text()) ?? "";

    expect(response?.status).toBe(200);
    expect(html.match(/<article>/g)).toHaveLength(1);
    expect(html.split("39 Farm documentation content").length - 1).toBe(1);
    expect(html).not.toContain('<template id="B:');
  });

  it("renders a feature the theme loads on demand in place, such as page feedback", async () => {
    const { FarmDocsPageRenderer } = await import("./page.js");
    const handler = createFarmDocsRuntimeHandler(
      { ...config, feedback: { enabled: true, question: "Did this help?" } },
      {
        clientEntry: "/farm-client.js",
        loadReactModule: async () => ({
          FarmDocsPage: (props) =>
            createElement(FarmDocsPageRenderer, {
              ...props,
              Content: () => createElement("p", null, "Farm documentation content."),
            }),
        }),
      },
    );

    const html = (await (await handler(new Request("https://farm.example/docs")))!.text()) ?? "";

    expect(html.match(/<section class="fd-feedback not-prose"/g)).toHaveLength(1);
    expect(html).toContain("Did this help?");
    expect(html).not.toContain('<template id="B:');
    expect(html).not.toContain("$RC");
  });

  it("renders a page once when the content is immutable, and on every request otherwise", async () => {
    let renders = 0;
    const options = {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }: { data: { title: string } }) => {
          renders += 1;
          return createElement("main", null, data.title);
        },
      }),
    };
    const production = createFarmDocsRuntimeHandler(config, { ...options, immutableContent: true });
    const development = createFarmDocsRuntimeHandler(config, options);
    const read = async (handler: typeof production) => {
      const response = await handler(new Request("https://farm.example/docs"));
      return {
        status: response?.status,
        headers: Object.fromEntries(response?.headers ?? []),
        html: await response?.text(),
      };
    };

    const [first, concurrent] = await Promise.all([read(production), read(production)]);
    const repeated = await read(production);
    expect(renders).toBe(1);
    expect(first.status).toBe(200);
    expect(concurrent).toEqual(first);
    expect(repeated).toEqual(first);

    renders = 0;
    const developmentFirst = await read(development);
    expect(await read(development)).toEqual(developmentFirst);
    expect(renders).toBe(2);
    // Reusing a render changes nothing a client receives.
    expect(developmentFirst).toEqual(first);
  });

  it("gives each request its own origin in a reused page", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      immutableContent: true,
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => createElement("main", null, data.title),
      }),
    });

    const first = await (await handler(new Request("https://one.example/docs")))?.text();
    const second = await (await handler(new Request("http://two.example:8080/docs")))?.text();

    expect(first).toContain('href="https://one.example/docs.md"');
    expect(second).toContain('href="http://two.example:8080/docs.md"');
    expect(second).not.toContain("one.example");
    expect(`${first}${second}`).not.toContain("farm-docs-origin-");
  });

  it("still answers navigation, Markdown, HEAD, and missing pages after reusing a render", async () => {
    let renders = 0;
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      immutableContent: true,
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => {
          renders += 1;
          return createElement("main", null, data.title);
        },
      }),
    });

    expect((await handler(new Request("https://farm.example/docs")))?.status).toBe(200);

    const navigation = await handler(
      new Request("https://farm.example/docs", {
        headers: { [FARM_DOCS_NAVIGATION_HEADER]: "1" },
      }),
    );
    expect(navigation?.headers.get("content-type")).toContain("application/json");
    expect(navigation?.headers.get("vary")).toBe(FARM_DOCS_NAVIGATION_HEADER);
    expect(await navigation?.json()).toMatchObject({
      data: { title: "Introduction", url: "/docs" },
    });

    const markdown = await handler(
      new Request("https://farm.example/docs", { headers: { Accept: "text/markdown" } }),
    );
    expect(markdown?.headers.get("content-type")).toContain("text/markdown");
    expect(await markdown?.text()).toContain("Farm documentation content.");

    const head = await handler(new Request("https://farm.example/docs", { method: "HEAD" }));
    expect(head?.status).toBe(200);
    expect(head?.headers.get("content-type")).toContain("text/html");
    expect(await head?.text()).toBe("");

    expect(await handler(new Request("https://farm.example/docs/missing"))).toBeNull();
    expect(await handler(new Request("https://farm.example/docs/missing"))).toBeNull();
    const missingNavigation = await handler(
      new Request("https://farm.example/docs/missing", {
        headers: { [FARM_DOCS_NAVIGATION_HEADER]: "1" },
      }),
    );
    expect(missingNavigation?.status).toBe(404);
    expect(renders).toBe(1);
  });

  it("does not keep a page whose render failed", async () => {
    let attempts = 0;
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      immutableContent: true,
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => {
          attempts += 1;
          if (attempts === 1) throw new Error("render failed");
          return createElement("main", null, data.title);
        },
      }),
    });

    await expect(handler(new Request("https://farm.example/docs"))).rejects.toThrow();
    const response = await handler(new Request("https://farm.example/docs"));
    expect(response?.status).toBe(200);
    expect(await response?.text()).toContain("<main>Introduction</main>");
  });

  it("serves the icons' sprite at the path pages reference, and lists it", async () => {
    const big = (index: number) => `<path d="M${index} 0${" L1 1".repeat(500)}"></path>`;
    const icons = { book: big(1), guide: big(2) };
    const sprite = getFarmDocsIconSprite(icons)!;
    const handler = createFarmDocsRuntimeHandler(
      { ...config, icons },
      { clientEntry: "/farm-client.js" },
    );

    const response = await handler(new Request(`https://farm.example${sprite.path}`));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(response?.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(response?.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(await response?.text()).toBe(sprite.svg);
    // Another sprite, such as another docs root's, is not this root's to answer.
    await expect(
      handler(new Request("https://farm.example/__farm_docs/icons/other.svg")),
    ).resolves.toBeNull();
    expect(listFarmDocsRoutes({ ...config, icons } as any).paths).toContain(sprite.path);
    expect(listFarmDocsRoutes(config as any).paths.join()).not.toContain("/__farm_docs/icons/");
  });

  it("lists the modules a page needs as modulepreload links in its head", async () => {
    const pages = {
      "/src/app/docs/page.md": ["/chunks/intro.js"],
      "/src/app/docs/guides.md": ["/chunks/guides.js"],
      "/src/app/docs/vue/guides.md": ["/chunks/vue-guides.js"],
    };
    const handler = createFarmDocsRuntimeHandler(
      {
        ...config,
        _preloadedContent: {
          ...config._preloadedContent,
          "/docs/guides.md": `---\ntitle: Guides\n---\n# Guides`,
        },
      },
      {
        clientEntry: "/farm-client.js",
        modulePreloads: {
          runtime: [
            "/farm-client.js",
            "/chunks/adapter.js",
            "/chunks/adapter.js",
            '/chunks/"q".js',
          ],
          pages,
        },
        loadReactModule: async () => ({
          FarmDocsPage: ({ data }) => createElement("main", null, data.title),
        }),
      },
    );
    const head = async (pathname: string) => {
      const html =
        (await (await handler(new Request(`https://farm.example${pathname}`)))?.text()) ?? "";
      return html.slice(0, html.indexOf("</head>"));
    };

    const intro = await head("/docs");
    expect(intro).toContain('<link rel="modulepreload" href="/farm-client.js">');
    expect(intro.match(/href="\/chunks\/adapter\.js"/g)).toHaveLength(1);
    expect(intro).toContain('<link rel="modulepreload" href="/chunks/&quot;q&quot;.js">');
    expect(intro).toContain('<link rel="modulepreload" href="/chunks/intro.js">');

    // The server's source path (`/docs/guides.md`) is matched to the client
    // build's key the way the browser loads it, not to another page's.
    const guides = await head("/docs/guides");
    expect(guides).toContain('<link rel="modulepreload" href="/chunks/guides.js">');
    expect(guides).not.toContain("/chunks/intro.js");
    expect(guides).not.toContain("/chunks/vue-guides.js");
  });

  it("adds no modulepreload links without module preloads", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => createElement("main", null, data.title),
      }),
    });

    const html = (await (await handler(new Request("https://farm.example/docs")))?.text()) ?? "";
    expect(html).not.toContain("modulepreload");
  });

  it("serves the bundled adapter CSS without a runtime filesystem dependency", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => createElement("main", null, data.title),
      }),
    });

    const response = await handler(new Request("https://farm.example/__farm_docs/browser.css"));
    const css = await response?.text();

    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toContain("text/css");
    expect(css?.length).toBeGreaterThan(100_000);
    expect(css).toContain(".\\[\\&_svg\\]\\:size-4");
  });

  it("serves the adapter CSS in a cascade layer so host utilities win", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => createElement("main", null, data.title),
      }),
    });

    const response = await handler(new Request("https://farm.example/__farm_docs/browser.css"));
    const css = (await response?.text()) ?? "";
    const layerStart = css.indexOf("@layer farm-docs-adapter {");

    // The theme's preflight and utilities (`.border`) sit inside the layer, so a host's own
    // `@layer utilities` rule such as `.border-l-4` takes precedence over them.
    expect(layerStart).toBeGreaterThan(0);
    expect(css.indexOf(".border {")).toBeGreaterThan(layerStart);
    expect(css.indexOf("::file-selector-button")).toBeGreaterThan(layerStart);
    expect(css.trimEnd().endsWith("}")).toBe(true);
    // @property registrations do not cascade and stay top-level, ahead of the layer.
    expect(css.indexOf("@property")).toBeLessThan(layerStart);
    expect(css.lastIndexOf("@property")).toBeLessThan(layerStart);
  });

  it("ranks the adapter CSS above a host's Tailwind preflight", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => createElement("main", null, data.title),
      }),
    });

    const response = await handler(new Request("https://farm.example/__farm_docs/browser.css"));
    const css = (await response?.text()) ?? "";

    // The page links this stylesheet before the host's, so its first statement fixes the order:
    // the host's `base` layer (Tailwind's preflight) ranks below the adapter, and the layers the
    // host declares later (`theme`, `components`, `utilities`) rank above it.
    expect(css.startsWith("@layer base, farm-docs-adapter;\n")).toBe(true);
    expect(css.match(/@layer [^{;]+;/g)).toEqual(["@layer base, farm-docs-adapter;"]);
  });

  it("serves the renderer-neutral UI's layout rules in the same layer", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => createElement("main", null, data.title),
      }),
    });

    const response = await handler(new Request("https://farm.example/__farm_docs/browser.css"));
    const css = (await response?.text()) ?? "";

    // The page writes no <style> of its own, so its grid comes from here.
    expect(
      css.indexOf('#nd-docs-layout[data-farm-docs-ui]{grid-template:"sidebar'),
    ).toBeGreaterThan(css.indexOf("@layer farm-docs-adapter {"));
  });

  it("links each docs page to its Markdown mirror in the document head", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => createElement("main", null, data.title),
      }),
    });

    const response = await handler(new Request("https://farm.example/docs/"));
    const html = (await response?.text()) ?? "";
    const head = html.slice(0, html.indexOf("</head>"));

    expect(head).toContain(
      '<link rel="alternate" type="text/markdown" href="https://farm.example/docs.md">',
    );
  });

  it("loads the adapter base CSS before host theme stylesheets", async () => {
    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      stylesheets: ["/src/app/globals.css"],
      loadReactModule: async () => ({
        FarmDocsPage: ({ data }) => createElement("main", null, data.title),
      }),
    });

    const response = await handler(new Request("https://farm.example/docs"));
    const html = await response?.text();

    expect(response?.status).toBe(200);
    // Served immutable, so the link names the stylesheet's content: new CSS gets a new URL.
    const href = html?.match(
      /<link rel="stylesheet" href="(\/__farm_docs\/browser\.css[^"]*)">/,
    )?.[1];
    const css = await (await handler(new Request(`https://farm.example${href}`)))!.text();
    const { createHash } = await import("node:crypto");
    expect(href).toBe(
      `/__farm_docs/browser.css?v=${createHash("sha256").update(css).digest("hex").slice(0, 16)}`,
    );
    expect(html).toContain('<link rel="stylesheet" href="/src/app/globals.css">');
    expect(html?.indexOf("/__farm_docs/browser.css")).toBeLessThan(
      html?.indexOf("/src/app/globals.css") ?? -1,
    );
  });

  it("resolves the stored theme before loading documentation styles", async () => {
    const handler = createFarmDocsRuntimeHandler(
      {
        ...config,
        themeToggle: { enabled: true, default: "light" },
      },
      {
        clientEntry: "/farm-client.js",
        stylesheets: ["/src/app/globals.css"],
        loadReactModule: async () => ({
          FarmDocsPage: ({ data }) => createElement("main", null, data.title),
        }),
      },
    );

    const response = await handler(new Request("https://farm.example/docs"));
    const html = await response?.text();

    expect(html).toContain('<html class="light"');
    expect(html).toContain('localStorage.getItem("theme")');
    expect(html?.indexOf('localStorage.getItem("theme")')).toBeLessThan(
      html?.indexOf("/__farm_docs/browser.css") ?? -1,
    );
  });

  it("reflects declared page actions and the derived GitHub edit URL", async () => {
    const handler = createFarmDocsRuntimeHandler(
      {
        ...config,
        contentDir: "src/app/docs",
        github: {
          url: "https://github.com/farming-labs/farm.js",
          directory: "docs",
        },
        pageActions: {
          copyMarkdown: { enabled: true },
          alignment: "right",
        },
        _preloadedContent: {
          "/src/app/docs/page.md": config._preloadedContent["/docs/page.md"],
        },
      },
      {
        clientEntry: "/farm-client.js",
        loadReactModule: async () => ({
          FarmDocsPage: ({ data }) => createElement("main", null, data.title),
        }),
      },
    );

    const response = await handler(new Request("https://farm.example/docs"));
    const html = await response?.text();

    expect(html).toContain('"pageActions":{"copyMarkdown":{"enabled":true},"alignment":"right"}');
    expect(html).toContain(
      '"editOnGithub":"https://github.com/farming-labs/farm.js/edit/main/docs/src/app/docs/page.md"',
    );
  });
});

describe("createFarmDocsMultiRuntimeHandler", () => {
  const harness = {
    ...config,
    nav: { title: "Harness" },
    _preloadedContent: {
      "/docs/page.md": `---\ntitle: Harness overview\n---\n# Harness overview\n\nHarness lighthouse text.`,
    },
  };
  const statewire = {
    ...config,
    entry: "statewire/docs",
    nav: { title: "Statewire" },
    _preloadedContent: {
      "/statewire/docs/page.md": `---\ntitle: Statewire overview\n---\n# Statewire overview\n\nStatewire beacon text.`,
    },
  };
  const options = {
    clientEntry: "/farm-client.js",
    loadReactModule: async () => ({
      FarmDocsPage: ({ data }: { data: { title: string } }) =>
        createElement("main", null, data.title),
    }),
  };

  it("serves each root's own sprite by its exact content-addressed path", async () => {
    const icons = (i: number) => ({ book: `<path d="M${i} 0${" L1 1".repeat(1000)}"/>` });
    const roots = [
      { ...harness, icons: icons(1) },
      { ...statewire, icons: icons(2) },
    ];
    const handle = createFarmDocsMultiRuntimeHandler(roots, options);
    for (const root of roots) {
      const sprite = getFarmDocsIconSprite(root.icons)!;
      const url = "https://farm.example" + sprite.path;
      const get = await handle(new Request(url));
      expect(get?.status).toBe(200);
      expect(await get?.text()).toBe(sprite.svg);
      const head = await handle(new Request(url, { method: "HEAD" }));
      expect(head?.headers.get("cache-control")).toContain("immutable");
      expect(head?.body).toBeNull();
    }
    expect(
      await handle(new Request("https://farm.example/__farm_docs/icons/unknown.svg")),
    ).toBeNull();
  });

  it("serves each root's pages and Markdown under its own entry", async () => {
    const handler = createFarmDocsMultiRuntimeHandler([harness, statewire], options);

    const harnessPage = await (await handler(new Request("https://farm.example/docs")))!.text();
    const statewirePage = await (await handler(
      new Request("https://farm.example/statewire/docs"),
    ))!.text();
    const statewireMarkdown = await (await handler(
      new Request("https://farm.example/statewire/docs.md"),
    ))!.text();

    expect(harnessPage).toContain("<main>Harness overview</main>");
    expect(statewirePage).toContain("<main>Statewire overview</main>");
    expect(statewireMarkdown).toContain("Statewire beacon text.");
    expect(await handler(new Request("https://farm.example/other"))).toBeNull();
  });

  it("answers the docs API for the root of the page that asked", async () => {
    const handler = createFarmDocsMultiRuntimeHandler([harness, statewire], options);
    const search = (referer: string) =>
      handler(new Request("https://farm.example/api/docs?query=beacon", { headers: { referer } }));

    const fromStatewire = await search("https://farm.example/statewire/docs");
    const fromHarness = await search("https://farm.example/docs");

    expect(JSON.stringify(await fromStatewire!.json())).toContain("/statewire/docs");
    expect(fromStatewire!.headers.get("vary")).toContain("Referer");
    expect(JSON.stringify(await fromHarness!.json())).not.toContain("/statewire/docs");
  });

  it("answers the docs API for the root named by ?root= over the Referer", async () => {
    const handler = createFarmDocsMultiRuntimeHandler([harness, statewire], options);

    const response = await handler(
      new Request("https://farm.example/api/docs?query=beacon&root=statewire/docs", {
        headers: { referer: "https://farm.example/docs" },
      }),
    );

    expect(JSON.stringify(await response!.json())).toContain("/statewire/docs");
    expect(response!.headers.get("vary")).toBeNull();
  });

  it("serves the roots listed in the config passed to createFarmDocsRuntimeHandler", async () => {
    const { _preloadedContent: statewireContent, ...statewireRoot } = statewire;
    const handler = createFarmDocsRuntimeHandler(
      {
        ...harness,
        _preloadedContent: { ...harness._preloadedContent, ...statewireContent },
        roots: [statewireRoot],
      },
      options,
    );

    const harnessPage = await (await handler(new Request("https://farm.example/docs")))!.text();
    const statewirePage = await (await handler(
      new Request("https://farm.example/statewire/docs"),
    ))!.text();

    expect(harnessPage).toContain("<main>Harness overview</main>");
    expect(statewirePage).toContain("<main>Statewire overview</main>");
  });

  it("serves site-wide files and MCP from the first root only", async () => {
    const registered: unknown[] = [];
    const handler = createFarmDocsMultiRuntimeHandler([harness, statewire], {
      ...options,
      registerMCPServer: (server) => {
        registered.push(server);
        return () => {};
      },
    });

    const llms = await (await handler(new Request("https://farm.example/llms.txt")))!.text();

    expect(llms).toContain("/docs");
    expect(llms).not.toContain("/statewire/docs");
    expect(registered).toEqual([expect.objectContaining({ path: "/api/docs/mcp" })]);
  });

  it("rejects two roots with the same entry", () => {
    expect(() => createFarmDocsMultiRuntimeHandler([harness, harness], options)).toThrow(
      "two docs roots share the entry /docs",
    );
  });
});

describe("prerendering", () => {
  const renderTitle = async () => ({
    FarmDocsPage: ({ data }: { data: { title: string } }) =>
      createElement("main", null, data.title),
  });

  it("lists pages that each render", async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farmjs-prerender-"));
    try {
      const contentDir = path.join(rootDir, "src", "app", "docs");
      mkdirSync(path.join(contentDir, "guides"), { recursive: true });
      writeFileSync(
        path.join(contentDir, "page.md"),
        "---\ntitle: Introduction\n---\n# Introduction",
      );
      writeFileSync(
        path.join(contentDir, "guides", "page.mdx"),
        "---\ntitle: Guides\n---\n# Guides",
      );
      writeFileSync(path.join(contentDir, "guides", "deploy.md"), "# Deploy");
      const docsConfig = { entry: "docs", docsPath: "/docs", contentDir: "src/app/docs" };

      const pages = listFarmDocsPages(docsConfig, { rootDir });

      expect(pages.sort()).toEqual(["/docs", "/docs/guides", "/docs/guides/deploy"]);
      const handler = createFarmDocsRuntimeHandler(docsConfig, {
        rootDir,
        loadReactModule: renderTitle,
      });
      for (const pathname of pages) {
        expect((await handler(new Request(`https://farm.example${pathname}`)))?.status).toBe(200);
      }
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("lists every path the runtime answers, for a host's static 404 page", async () => {
    const routes = listFarmDocsRoutes({
      entry: "guides",
      cloud: { apiRoute: "/api/guides" },
      mcp: { route: "/api/guides/mcp" },
      apiReference: { enabled: true, path: "reference" },
    } as any);

    expect(routes.prefixes).toEqual([
      "/guides",
      "/api/guides",
      "/reference",
      "/api/guides/mcp",
      "/mcp",
      "/.well-known/mcp",
      "/.well-known/agent-skills",
      "/.well-known/skills",
    ]);
    expect(routes.paths).toContain("/llms.txt");
    expect(routes.paths).toContain("/__farm_docs/browser.css");
    // Unconfigured, the API reference path belongs to the app.
    expect(listFarmDocsRoutes({ entry: "docs" } as any).prefixes).not.toContain("/api-reference");

    const handler = createFarmDocsRuntimeHandler(config, {
      clientEntry: "/farm-client.js",
      loadReactModule: renderTitle,
    });
    expect(await handler(new Request("https://farm.example/llms.txt"))).not.toBeNull();
    expect(await handler(new Request("https://farm.example/wp-login.php"))).toBeNull();
  });

  it("lists the default locale's pages, which is what a page URL renders", () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "farmjs-prerender-i18n-"));
    try {
      mkdirSync(path.join(rootDir, "docs", "en"), { recursive: true });
      mkdirSync(path.join(rootDir, "docs", "fr"), { recursive: true });
      writeFileSync(path.join(rootDir, "docs", "en", "page.md"), "# Welcome");
      writeFileSync(path.join(rootDir, "docs", "en", "install.md"), "# Install");
      writeFileSync(path.join(rootDir, "docs", "fr", "page.md"), "# Bienvenue");

      expect(
        listFarmDocsPages(
          { entry: "docs", i18n: { locales: ["en", "fr"], defaultLocale: "en" } } as any,
          { rootDir },
        ).sort(),
      ).toEqual(["/docs", "/docs/install"]);
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("leaves the build's origin out of a prerendered page", async () => {
    const prerender = { headers: { "x-nitro-prerender": "/docs" } };
    const relative = createFarmDocsRuntimeHandler(
      { ...config, og: { enabled: true, type: "dynamic", endpoint: "/api/og" } },
      { clientEntry: "/farm-client.js", immutableContent: true, loadReactModule: renderTitle },
    );

    const page = await (await relative(new Request("http://localhost/docs", prerender)))!.text();
    expect(page).toContain('<link rel="alternate" type="text/markdown" href="/docs.md">');
    expect(page).toContain('content="/api/og?title=Introduction');
    expect(page).not.toContain("localhost");
    // The same cached render still answers a live request with its own origin.
    const live = await (await relative(new Request("https://docs.example/docs")))!.text();
    expect(live).toContain('href="https://docs.example/docs.md"');

    const configured = createFarmDocsRuntimeHandler(
      { ...config, sitemap: { baseUrl: "https://docs.example/" } },
      { clientEntry: "/farm-client.js", loadReactModule: renderTitle },
    );
    expect(
      await (await configured(new Request("http://localhost/docs", prerender)))!.text(),
    ).toContain('href="https://docs.example/docs.md"');
  });
});
