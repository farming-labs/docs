import { describe, expect, it } from "vitest";
import { createDocsMarkdownResponse, renderDocsLlmsTxt } from "./agent.js";
import { buildDocsContentSnapshot, performDocsSearch } from "./search.js";
import type { DocsAccessPrincipal, DocsSearchSourcePage } from "./types.js";

const principal: DocsAccessPrincipal = {
  id: "agent-1",
  scopes: ["docs:private"],
  claims: { role: "editor" },
};

const pages: DocsSearchSourcePage[] = [
  {
    title: "Public guide",
    url: "/docs/public",
    content: "Public installation guidance.",
  },
  {
    title: "Private runbook",
    url: "/docs/private",
    content: "Private sentinel deployment runbook.",
    agent: {
      access: {
        scopes: ["docs:private"],
        claims: { role: ["admin", "editor"] },
      },
    },
  },
];

describe("page access across agent surfaces", () => {
  it("omits protected pages from public llms.txt, search, and content sync", async () => {
    const llms = renderDocsLlmsTxt(pages);
    expect(llms.llmsFullTxt).toContain("Public installation guidance");
    expect(llms.llmsFullTxt).not.toContain("Private sentinel");

    expect(await performDocsSearch({ pages, query: "sentinel" })).toEqual([]);
    expect(
      (await buildDocsContentSnapshot({ pages })).documents.map((document) => document.url),
    ).toEqual(["/docs/public"]);
  });

  it("includes protected search and sync content for a matching principal", async () => {
    const results = await performDocsSearch({ pages, query: "sentinel", principal });
    expect(results[0]?.url).toBe("/docs/private");
    expect(
      (await buildDocsContentSnapshot({ pages, principal })).documents.map(
        (document) => document.url,
      ),
    ).toEqual(["/docs/private", "/docs/public"]);
  });

  it("returns a private, body-free 404 for denied Markdown requests", async () => {
    const request = new Request("https://docs.example.com/docs/private.md");
    const denied = createDocsMarkdownResponse({
      request,
      requestedPath: "private",
      document: "Private sentinel deployment runbook.",
      access: pages[1]!.agent!.access,
    });
    expect(denied.status).toBe(404);
    expect(denied.headers.get("cache-control")).toBe("private, no-store");
    expect(await denied.text()).not.toContain("sentinel");

    const allowed = createDocsMarkdownResponse({
      request,
      requestedPath: "private",
      document: "Private sentinel deployment runbook.",
      access: pages[1]!.agent!.access,
      principal,
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toContain("Private sentinel");
  });

  it("skips recovery policies for resolved and denied Markdown requests", () => {
    let reads = 0;
    const candidates = [
      {
        ...pages[1]!,
        get agent() {
          reads++;
          return pages[1]!.agent;
        },
      },
    ];
    const url = "https://docs.example.com/docs/public.md";
    const options = {
      requestedPath: "public",
      document: "# Public guide\n\n## Install\n\nRun the command.",
      pages: candidates,
    };
    const request = new Request(url);
    const response = createDocsMarkdownResponse({ ...options, request });
    expect(response.status).toBe(200);
    const etag = response.headers.get("etag")!;
    expect(etag).toBeTruthy();
    for (const [req, status] of [
      [new Request(url, { method: "HEAD" }), 200],
      [new Request(url, { headers: { "If-None-Match": etag } }), 304],
      [new Request(url + "?section=install"), 200],
      [new Request(url + "?sections=1"), 200],
    ] as const) {
      expect(createDocsMarkdownResponse({ ...options, request: req }).status).toBe(status);
    }
    const guarded = { ...options, request, access: pages[1]!.agent!.access };
    expect(createDocsMarkdownResponse(guarded).status).toBe(404);
    expect(createDocsMarkdownResponse({ ...guarded, principal }).status).toBe(200);
    expect(reads).toBe(0);
  });

  it("filters Markdown recovery suggestions and redirects for the requesting principal", async () => {
    const options = {
      request: new Request("https://docs.example.com/docs/privat.md"),
      requestedPath: "privat",
      document: null,
      pages,
    };
    const response = createDocsMarkdownResponse(options);
    expect(response.status).toBe(404);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).not.toContain("Private runbook");

    const allowed = createDocsMarkdownResponse({ ...options, principal });
    expect(allowed.status).toBe(307);
    expect(allowed.headers.get("location")).toBe("https://docs.example.com/docs/private.md");
  });
});
