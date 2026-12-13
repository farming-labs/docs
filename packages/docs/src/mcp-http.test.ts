import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocsMcpSource } from "./mcp.js";

const source: DocsMcpSource = {
  entry: "docs",
  siteTitle: "Example Docs",
  getPages: () => [
    {
      slug: "",
      url: "/docs",
      title: "Introduction",
      description: "Start here.",
      content: "# Introduction\n\nStart here.",
      rawContent: "# Introduction\n\nStart here.",
    },
  ],
  getNavigation: () => ({ name: "Docs", children: [] }),
};

function listTools(handlers: { POST: (context: { request: Request }) => Promise<Response> }) {
  return handlers.POST({
    request: new Request("http://localhost/api/docs/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }),
  });
}

afterEach(() => {
  vi.doUnmock("@modelcontextprotocol/server");
  vi.doUnmock("zod/v4");
  vi.doUnmock("./mcp.js");
  vi.resetModules();
});

describe("createDocsMcpHttpHandler", () => {
  it("loads the MCP SDK and zod on the first request, not at startup", async () => {
    const loaded: string[] = [];
    for (const id of ["@modelcontextprotocol/server", "zod/v4"]) {
      vi.doMock(id, async (importOriginal) => {
        loaded.push(id);
        return importOriginal();
      });
    }
    // What a bundled docs server keeps at startup: the handler, its config and the server card.
    const { createDocsMcpHttpHandler } = await import("./mcp-http.js");
    const { createDocsMcpServerCard } = await import("./mcp-server-card.js");

    const handlers = createDocsMcpHttpHandler({ source });
    try {
      createDocsMcpServerCard({
        endpointUrl: "http://localhost/api/docs/mcp",
        name: "Example Docs",
        version: "1.0.0",
      });
      expect(loaded).toEqual([]);

      const response = await listTools(handlers);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("search_docs");
      expect(loaded.sort()).toEqual(["@modelcontextprotocol/server", "zod/v4"]);
    } finally {
      await handlers.close?.();
    }
  });

  it("rejects an invalid mcp config when it is created", async () => {
    const { createDocsMcpHttpHandler } = await import("./mcp-http.js");

    expect(() =>
      createDocsMcpHttpHandler({
        source,
        mcp: { security: { protectedResource: { authorizationServers: ["/relative-issuer"] } } },
      }),
    ).toThrow(/authorizationServers/);
  });

  it("rejects a request after close() like the eagerly created server", async () => {
    const lazy = await import("./mcp-http.js");
    const eager = await import("./mcp.js");

    for (const { createDocsMcpHttpHandler } of [lazy, eager]) {
      const handlers = createDocsMcpHttpHandler({ source });
      await handlers.close?.();
      await expect(listTools(handlers)).rejects.toThrow(/closed/);
    }
  });

  it("answers every request with a failed load and still closes", async () => {
    vi.doMock("./mcp.js", () => ({
      createDocsMcpHttpHandler: () => {
        throw new Error("MCP server failed to start");
      },
    }));
    const { createDocsMcpHttpHandler } = await import("./mcp-http.js");

    const handlers = createDocsMcpHttpHandler({ source });
    await expect(listTools(handlers)).rejects.toThrow(/MCP server failed to start/);
    await expect(listTools(handlers)).rejects.toThrow(/MCP server failed to start/);
    await expect(handlers.close?.()).resolves.toBeUndefined();
  });
});
