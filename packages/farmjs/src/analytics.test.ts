import { _runWithAfterRequest } from "@farm.js/core/after";
import { describe, expect, it } from "vitest";
import { createDocsServer } from "./server.js";

function createServer(
  onEvent: (event: { type: string; timestamp?: string }) => Promise<void>,
  { includeInputs = true } = {},
) {
  return createDocsServer({
    entry: "docs",
    nav: { title: "Farm Docs" },
    analytics: { enabled: true, console: false, includeInputs, onEvent },
    _preloadedContent: {
      "/docs/page.md": `---
title: Routing
description: Route requests in a Farm application.
---

# Routing

Farm routes every request through the app directory.`,
    },
  } as any);
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("analytics delivery", () => {
  it("sends a search response before its analytics event inside a Farm request", async () => {
    const delivery = deferred();
    const events: Array<{ type: string; timestamp?: string; input?: unknown }> = [];
    const server = createServer(async (event) => {
      events.push(event);
      await delivery.promise;
    });
    const lifetimes: Promise<void>[] = [];
    const request = new Request("https://farm.example/api/docs?query=routing");
    const requestedAt = Date.now();

    const response = await _runWithAfterRequest(
      request,
      async () => (await server.handle(request))!,
      {
        waitUntil: (promise) => lifetimes.push(promise),
      },
    );

    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).toContain("Routing");
    expect(lifetimes).toHaveLength(1);
    let settled = false;
    void lifetimes[0].then(() => {
      settled = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events.map((event) => event.type)).toEqual(["api_search"]);
    expect(events[0].input).toEqual({ query: "routing" });
    expect(Date.parse(events[0].timestamp!)).toBeGreaterThanOrEqual(requestedAt - 1);
    expect(settled).toBe(false);

    delivery.resolve();
    await lifetimes[0];
    expect(settled).toBe(true);
  });

  it("sends an Ask AI error response before its analytics event inside a Farm request", async () => {
    const delivery = deferred();
    const events: Array<{ type: string }> = [];
    const server = createServer(async (event) => {
      events.push(event);
      await delivery.promise;
    });
    const request = new Request("https://farm.example/api/docs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "How do routes work?" }] }),
    });
    const lifetimes: Promise<void>[] = [];

    // handle() leaves a 404 to the app, so call the Ask AI handler directly.
    const response = await _runWithAfterRequest(request, () => server.POST({ request }), {
      waitUntil: (promise) => lifetimes.push(promise),
    });

    expect(response.status).toBe(404);
    await response.text();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events.map((event) => event.type)).toEqual(["api_ai_error"]);
    delivery.resolve();
    await Promise.all(lifetimes);
  });

  function mcpToolCall(name: string, args: Record<string, unknown>) {
    return new Request("https://farm.example/api/docs/mcp", {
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

  it("answers an MCP tool call before its analytics events inside a Farm request", async () => {
    const delivery = deferred();
    const events: Array<{ type: string; source?: string; input?: unknown }> = [];
    const server = createServer(async (event) => {
      events.push(event);
      await delivery.promise;
    });
    const request = mcpToolCall("search_docs", { query: "routing" });
    const lifetimes: Promise<void>[] = [];

    try {
      const response = await Promise.race([
        _runWithAfterRequest(request, async () => (await server.handle(request))!, {
          waitUntil: (promise) => lifetimes.push(promise),
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("The MCP response waited for analytics.")), 2_000),
        ),
      ]);

      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Routing");
      // Farm runs after() callbacks in order, so the tool event follows the request event.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(events.map((event) => event.type)).toEqual(["mcp_request"]);
    } finally {
      delivery.resolve();
    }
    await Promise.all(lifetimes);
    expect(events.map((event) => [event.type, event.source])).toEqual([
      ["mcp_request", "mcp"],
      ["mcp_tool", "mcp"],
    ]);
    expect(events[1].input).toEqual({ query: "routing" });
  });

  it("keeps MCP inputs out of analytics when the site leaves them out", async () => {
    const events: Array<{ type: string; input?: unknown }> = [];
    const server = createServer(
      async (event) => {
        events.push(event);
      },
      { includeInputs: false },
    );
    const request = mcpToolCall("search_docs", { query: "routing" });
    const lifetimes: Promise<void>[] = [];

    const response = await _runWithAfterRequest(
      request,
      async () => (await server.handle(request))!,
      { waitUntil: (promise) => lifetimes.push(promise) },
    );
    await response.text();
    await Promise.all(lifetimes);

    expect(events.map((event) => event.type)).toEqual(["mcp_request", "mcp_tool"]);
    expect(events.every((event) => event.input === undefined)).toBe(true);
  });

  it("delivers the event before responding when called outside a Farm request", async () => {
    const order: string[] = [];
    const server = createServer(async (event) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(event.type);
    });

    const response = await server.handle(
      new Request("https://farm.example/api/docs?query=routing"),
    );
    order.push("response");

    expect(response?.status).toBe(200);
    expect(order).toEqual(["api_search", "response"]);
  });
});
