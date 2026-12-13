import { DEFAULT_MCP_NAME, resolveDocsMcpConfig } from "./mcp-config.js";
import type { CreateDocsMcpServerOptions, DocsMcpHttpHandlers } from "./mcp.js";

/**
 * Creates the docs MCP HTTP handler. An invalid `mcp` config still throws here, but the MCP server,
 * its SDK and the tool schemas load on the first request, so a bundled docs server keeps them out
 * of the code it runs at startup.
 */
export function createDocsMcpHttpHandler(options: CreateDocsMcpServerOptions): DocsMcpHttpHandlers {
  resolveDocsMcpConfig(options.mcp, {
    defaultName: options.defaultName ?? options.source.siteTitle ?? DEFAULT_MCP_NAME,
    defaultVersion: options.defaultVersion,
  });

  let handlers: Promise<DocsMcpHttpHandlers> | undefined;
  let closed = false;
  const load = (): Promise<DocsMcpHttpHandlers> => {
    if (handlers) return handlers;
    // A request after close() gets a closed server, as it did when the server started eagerly.
    const closeOnLoad = closed;
    return (handlers = import("./mcp.js").then(async (mcp) => {
      const loaded = mcp.createDocsMcpHttpHandler(options);
      if (closeOnLoad) await loaded.close?.();
      return loaded;
    }));
  };

  return {
    GET: async (context) => (await load()).GET(context),
    POST: async (context) => (await load()).POST(context),
    DELETE: async (context) => (await load()).DELETE(context),
    OPTIONS: async (context) => (await load()).OPTIONS(context),
    close: async () => {
      closed = true;
      // A server that failed to load holds nothing to close; its requests already got the error.
      const loaded = await handlers?.catch(() => undefined);
      await loaded?.close?.();
    },
  };
}
