import type { DocsConfig } from "@farming-labs/docs";
import type { FarmDocsPageData } from "./server.js";
import { FARM_DOCS_NAVIGATION_HEADER, getFarmDocsPageDataPath } from "./runtime.js";

export interface FarmDocsNavigationOptions {
  history: "push" | "replace" | "none";
  scroll: boolean;
  fallback: "assign" | "reload";
}

export interface FarmDocsNavigationEnvironment {
  getHref(): string;
  fetch(input: string, init: RequestInit): Promise<Response>;
  assign(url: string): void;
  reload(): void;
  updateHistory(mode: "push" | "replace", url: URL): void;
  setPending(pending: boolean): void;
  scheduleScroll(url: URL): void;
}

export interface FarmDocsNavigator {
  navigate(href: string, options: FarmDocsNavigationOptions): Promise<void>;
  dispose(): void;
}

interface FarmDocsNavigationPayload {
  data: FarmDocsPageData;
}

function normalizeRoutePath(value: string): string {
  if (value === "/") return value;
  return `/${value.replace(/^\/+|\/+$/g, "")}`;
}

function isDocsNavigationUrl(
  url: URL,
  config: DocsConfig,
  data: FarmDocsPageData,
  origin: string,
): boolean {
  if (url.origin !== origin || url.pathname.endsWith(".md")) return false;

  const configuredPath = (config as DocsConfig & { docsPath?: string }).docsPath;
  const basePath = normalizeRoutePath(configuredPath ?? data.entry ?? "docs");
  const pathname = normalizeRoutePath(url.pathname);
  return basePath === "/" || pathname === basePath || pathname.startsWith(`${basePath}/`);
}

// The server writes this bootstrap as JSON, and that JSON escapes `<`, so the first
// `;</script>` after it closes the script.
const FARM_DOCS_BOOTSTRAP = /<script[^>]*>window\.__FARM_DOCS_ADAPTER__=(\{[\s\S]*?\});<\/script>/;

/**
 * A docs server answers navigation with JSON. A prerendered page is a static file that
 * answers with its HTML instead, which carries the same page data in its bootstrap.
 */
async function readNavigationPayload(
  response: Response,
): Promise<Partial<FarmDocsNavigationPayload>> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) return await response.json();
  if (!contentType.includes("text/html")) {
    throw new Error(`Farm docs navigation returned ${contentType || "no content type"}.`);
  }
  const bootstrap = FARM_DOCS_BOOTSTRAP.exec(await response.text())?.[1];
  if (!bootstrap) throw new Error("Farm docs navigation returned a page without docs data.");
  return { data: (JSON.parse(bootstrap) as Partial<FarmDocsNavigationPayload>).data };
}

function isAbortError(error: unknown): boolean {
  return Boolean(
    error && typeof error === "object" && "name" in error && error.name === "AbortError",
  );
}

export function createFarmDocsNavigator(input: {
  config: DocsConfig;
  data: FarmDocsPageData;
  environment: FarmDocsNavigationEnvironment;
  /** Load what a page needs before it is shown, such as its compiled Markdown. */
  prepare?(data: FarmDocsPageData): Promise<void>;
  onData(data: FarmDocsPageData, scrollTarget: URL | null): void;
}): FarmDocsNavigator {
  let currentData = input.data;
  let renderedSearch = new URL(input.environment.getHref()).search;
  let request: { id: number; controller: AbortController } | null = null;
  let requestSequence = 0;
  let disposed = false;

  function cancelPending() {
    if (!request) return;
    request.controller.abort();
    request = null;
    input.environment.setPending(false);
  }

  async function navigate(href: string, options: FarmDocsNavigationOptions): Promise<void> {
    if (disposed) return;

    const currentUrl = new URL(input.environment.getHref());
    const url = new URL(href, currentUrl);
    if (!isDocsNavigationUrl(url, input.config, currentData, currentUrl.origin)) {
      cancelPending();
      input.environment.assign(url.href);
      return;
    }

    const renderedUrl = new URL(currentData.url, currentUrl.origin);
    if (url.pathname === renderedUrl.pathname && url.search === renderedSearch) {
      cancelPending();
      if (options.history !== "none") input.environment.updateHistory(options.history, url);
      if (options.scroll) input.environment.scheduleScroll(url);
      return;
    }

    request?.controller.abort();
    const nextRequest = {
      id: ++requestSequence,
      controller: new AbortController(),
    };
    request = nextRequest;
    input.environment.setPending(true);

    try {
      // A prerendered page has its data in a file beside it; fetching that skips the page's
      // HTML. A server that does not answer it, or a page whose guard does not cover it, falls
      // back to asking the page's own URL for its data.
      // Prerendered files contain only the default locale, even with a query string.
      const localized = url.searchParams.has("lang") || url.searchParams.has("locale");
      let response = localized
        ? undefined
        : await input.environment.fetch(new URL(getFarmDocsPageDataPath(url.pathname), url).href, {
            cache: "no-cache",
            headers: { Accept: "application/json" },
            signal: nextRequest.controller.signal,
          });
      if (!response?.ok) {
        response = await input.environment.fetch(url.href, {
          cache: "no-store",
          headers: {
            Accept: "application/json",
            [FARM_DOCS_NAVIGATION_HEADER]: "1",
          },
          signal: nextRequest.controller.signal,
        });
      }
      if (!response.ok) {
        throw new Error(`Farm docs navigation returned ${response.status}.`);
      }

      const payload = await readNavigationPayload(response);
      if (!payload.data?.sourcePath || typeof payload.data.url !== "string") {
        throw new Error("Farm docs navigation returned an invalid page payload.");
      }
      if (disposed || request?.id !== nextRequest.id) return;
      await input.prepare?.(payload.data);
      if (disposed || request?.id !== nextRequest.id) return;

      if (options.history !== "none") input.environment.updateHistory(options.history, url);
      currentData = payload.data;
      renderedSearch = url.search;
      input.onData(payload.data, options.scroll ? url : null);
    } catch (error) {
      if (disposed || request?.id !== nextRequest.id || isAbortError(error)) return;
      if (options.fallback === "reload") input.environment.reload();
      else input.environment.assign(url.href);
    } finally {
      if (request?.id === nextRequest.id) {
        request = null;
        input.environment.setPending(false);
      }
    }
  }

  return {
    navigate,
    dispose() {
      disposed = true;
      cancelPending();
    },
  };
}
