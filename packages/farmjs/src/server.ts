import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after } from "@farm.js/core/after";
import matter from "gray-matter";
import type { ComponentType, ReactElement } from "react";
import {
  acceptsDocsMarkdown,
  applySidebarFolderIndexBehavior,
  buildDocsAskAIContext,
  buildDocsSearchFacets,
  buildDocsAgentDiscoverySpec,
  compactDocsAgentDiscoverySpec,
  buildDocsConfigMap,
  buildDocsDiagnostics,
  createDocsContentChangeFeed,
  createDocsContentChangesHttpResponse,
  createDocsCacheableResponse,
  createDocsStandardsDiscoveryResponse,
  createDocsMarkdownResponse,
  createDocsRobotsResponse,
  createDocsSitemapResponse,
  createDocsAgentTraceContext,
  createDocsAgentTraceId,
  emitDocsAgentTraceEvent,
  emitDocsAnalyticsEvent,
  emitDocsTelemetryAgentSurfaceEvent,
  emitDocsTelemetryProjectEvent,
  formatDocsAskAIPackageHints,
  formatDocsLastModifiedDate,
  findDocsMarkdownPage,
  getDocsLlmsTxtMaxCharsIssue,
  getDocsAgentManifestLinkHeader,
  getDocsDiscoveryLinkHeader,
  isDocsAgentDiscoveryRequest,
  isDocsContentChangesRequest,
  isDocsAgentsRequest,
  isDocsConfigRequest,
  isDocsDiagnosticsRequest,
  isDocsSkillRequest,
  normalizeDocsRelated,
  normalizePageAgentFrontmatter,
  normalizeDocsOkfTrustMetadataInput,
  parseDocsAgentFeedbackData,
  performDocsSearch,
  performDocsSearchWithMetadata,
  renderDocsMarkdownDocument,
  renderDocsLlmsTxt,
  renderDocsAgentsDocument,
  renderDocsSkillDocument,
  readDocsSitemapManifestFromContentMap,
  stripGeneratedAgentProvenance,
  resolveDocsAudienceMdxContent,
  resolveDocsAgentFeedbackConfig,
  resolveDocsAgentFeedbackRequest,
  resolvePageSidebarFolderIndexBehavior,
  resolveAskAISearchRequestConfig,
  resolveDocsSearchAudience,
  resolveDocsSearchError,
  resolveDocsSearchRequest,
  resolveSearchRequestConfig,
  resolveDocsI18n,
  resolveDocsLlmsTxtRequest,
  resolveDocsLocale,
  resolveDocsMarkdownRequest,
  resolveDocsMetadataBaseUrl,
  resolveDocsContentChangesConfig,
  resolveDocsRequestApiRoute,
  resolveDocsRetrievalLastModified,
  resolveDocsPublishedAgentSkill,
  resolveDocsStandardsDiscoveryRequest,
  resolveDocsPath,
  formatGithubEditUrl,
  resolveGeneratedPageTitle,
  resolvePageReadingTime,
  resolveReadingTimeOptions,
  resolveDocsSitemapPageLastmod,
  resolveDocsSitemapRequest,
  resolveDocsAgentsFormat,
  resolveDocsSkillFormat,
  inferDocsTelemetryAgentSurface,
  renderDocsPageStructuredDataJson,
  selectDocsLlmsTxtContent,
  validateDocsAgentFeedbackPayload,
  withDocsOpenApiOperationCounts,
  buildPageOpenGraph,
  buildPageTwitter,
  resolveTitle,
  applyThemeConfigDefaults,
  resolveDocsPageAudience,
} from "@farming-labs/docs";
import type {
  DocsAgentTraceEventInput,
  DocsAnalyticsEventInput,
  DocsAskAIMcpConfig,
  DocsConfig,
  OrderingItem,
  PageFrontmatter,
} from "@farming-labs/docs";
import {
  buildApiReferenceOpenApiDocumentAsync,
  buildApiReferenceOperationPagesAsync,
  createApiReferenceOperationMarkdownResponse,
  createDocsMcpHttpHandler,
  createDocsMcpServerCard,
  createDocsMcpServerCardResponse,
  createDocsRootHandler,
  DOCS_MCP_SERVER_CARD_SUFFIX,
  readDocsAppVersion,
  readDocsSitemapManifest,
  resolveApiReferenceConfig,
  resolveApiReferenceOpenApiDiscovery,
  resolveDocsMcpConfig,
  resolveConfiguredAgentSkills,
  resolveDocsRoots,
} from "@farming-labs/docs/server";

import type { DocsMcpHttpHandlers } from "@farming-labs/docs/server";
import {
  bundledAgentSkills,
  bundledAppVersion,
  bundledRootDocuments,
} from "@farming-labs/docs/agent-skills-bundle";
import {
  loadDocsNavTree,
  flattenNavTree,
  normalizeDocsFrontmatterLastmod,
  readFarmDocsLastModifiedManifest,
  resolveFarmDocsSourceLastModified,
} from "./content.js";
import type { PageNode, NavNode, NavTree, ContentPage } from "./content.js";
import {
  listDocsContentFiles,
  readDocsContentFile,
  type DocsContentFile,
} from "./content-files.js";
import { farmDocsLink, farmDocsPageUrl, farmDocsPath, farmDocsSourceSlug } from "./page-path.js";
import farmDocsBrowserCss from "./browser-css.generated.js";
import { FARM_DOCS_UNIVERSAL_CSS } from "./universal-css.js";
import { hasUnserializableValues } from "./config-values.js";
import {
  createFarmDocsResponseCache,
  FARM_DOCS_RESPONSE_CACHE_MAX_SIZE,
} from "./response-cache.js";
import {
  FARM_DOCS_NAVIGATION_HEADER,
  getFarmDocsPagePathFromDataPath,
  getFarmDocsPageDataPath,
} from "./runtime.js";
export { createFarmjsApiReference } from "./api-reference.js";
import { FARM_DOCS_ICON_SPRITE_PREFIX, getFarmDocsIconSprite } from "./icon-sprite.js";
import { resolveDocsModule } from "./module-map.js";
// Farm core reads this from the server entry, to prerender each page's data beside the page.
export { getFarmDocsPageDataPath };

const FARM_DOCS_BROWSER_CSS_PATH = "/__farm_docs/browser.css";
const FARM_DOCS_BROWSER_CSS_LAYER = "farm-docs-adapter";

/**
 * The theme's precompiled browser CSS carries Tailwind's preflight and utilities outside any
 * cascade layer, and unlayered rules beat every layered one. Served as is, `.border` from it
 * overrode a host app's own `border-l-4` in `@layer utilities`. Inside a layer declared before
 * the host's stylesheets, the host's components and utilities override it, as they do when the
 * host compiles the theme itself.
 *
 * The layer comes after `base`, which this stylesheet declares first. A host's Tailwind puts its
 * preflight there, and the preflight resets every heading, margin, and padding the theme sets: a
 * host's `h1 { font-size: inherit }` drew the page title at body size. The host's `theme` layer is
 * declared after it by the host's own stylesheet, so the host's design tokens still win.
 * `@property` rules stay top-level: they register custom properties and do not take part in the
 * cascade.
 */
function layerFarmDocsBrowserCss(css: string): string {
  const properties: string[] = [];
  const rules = css.replace(/@property\s+[^{]+\{[^}]*\}\s*/g, (rule) => {
    properties.push(rule.trim());
    return "";
  });
  return `@layer base, ${FARM_DOCS_BROWSER_CSS_LAYER};\n${properties.join("\n")}\n@layer ${FARM_DOCS_BROWSER_CSS_LAYER} {\n${rules}\n}\n`;
}

let layeredFarmDocsBrowserCss: string | undefined;

function loadFarmDocsBrowserCss(): string {
  layeredFarmDocsBrowserCss ??= layerFarmDocsBrowserCss(
    `${farmDocsBrowserCss}\n${FARM_DOCS_UNIVERSAL_CSS}`,
  );
  return layeredFarmDocsBrowserCss;
}

let farmDocsBrowserCssHref: string | undefined;

/**
 * The stylesheet's URL as pages link it, versioned by its content. It is served `immutable`, so
 * a browser keeps it until the URL changes: a release whose CSS differs links a new URL, and a
 * page cached before it keeps the stylesheet it was rendered with.
 */
function getFarmDocsBrowserCssHref(): string {
  farmDocsBrowserCssHref ??= `${FARM_DOCS_BROWSER_CSS_PATH}?v=${createHash("sha256")
    .update(loadFarmDocsBrowserCss())
    .digest("hex")
    .slice(0, 16)}`;
  return farmDocsBrowserCssHref;
}

// The page is buffered until every boundary resolves, so React has nothing to
// stream progressively. Without a chunk limit it would still outline any
// completed boundary over 12.8 KB: the fallback stays in place and the content
// follows in a hidden segment. The docs layout uses the page itself as the
// fallback of its page boundary, so every large page was rendered and sent
// twice. Write completed content in place instead.
const FARM_DOCS_RENDER_OPTIONS = { progressiveChunkSize: Number.POSITIVE_INFINITY };

type ReactDOMServerModule = typeof import("react-dom/server");

async function renderFarmDocsMarkup(
  ReactDOMServer: ReactDOMServerModule,
  element: ReactElement,
): Promise<string> {
  const server = ReactDOMServer as ReactDOMServerModule & {
    renderToReadableStream?: (
      children: ReactElement,
      options?: { onError?: (error: unknown) => void; progressiveChunkSize?: number },
    ) => Promise<ReadableStream<Uint8Array> & { allReady?: Promise<void> }>;
  };

  if (server.renderToReadableStream) {
    const stream = await server.renderToReadableStream(element, FARM_DOCS_RENDER_OPTIONS);
    await stream.allReady;
    return new Response(stream).text();
  }

  return new Promise<string>((resolve, reject) => {
    const destination = new PassThrough();
    const chunks: Buffer[] = [];
    destination.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    destination.on("error", reject);
    destination.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));

    const renderer = server.renderToPipeableStream(element, {
      ...FARM_DOCS_RENDER_OPTIONS,
      onAllReady() {
        renderer.pipe(destination);
      },
      onShellError(error) {
        reject(error);
      },
      onError(error) {
        if (!destination.readableEnded) destination.destroy(error as Error);
      },
    });
  });
}

function isApiReferenceOpenApiRequest(url: URL): boolean {
  return url.searchParams.get("format")?.trim() === "openapi";
}

interface GithubConfigObj {
  url: string;
  branch?: string;
  directory?: string;
  editUrl?: string;
}

interface AIProviderConfig {
  baseUrl: string;
  apiKey?: string;
}

interface AIModelEntry {
  id: string;
  label: string;
  provider?: string;
}

interface AIConfigObj {
  enabled?: boolean;
  model?: string | { models?: AIModelEntry[]; defaultModel?: string };
  providers?: Record<string, AIProviderConfig>;
  systemPrompt?: string;
  baseUrl?: string;
  apiKey?: string;
  maxResults?: number;
  useMcp?: boolean | DocsAskAIMcpConfig;
  suggestedQuestions?: string[];
  aiLabel?: string;
  packageName?: string;
  docsUrl?: string;
}

function resolveAIModelAndProvider(
  aiConfig: AIConfigObj,
  requestedModelId?: string,
): { model: string; baseUrl: string; apiKey: string | undefined } {
  const raw = aiConfig.model;
  const modelList: AIModelEntry[] = (typeof raw === "object" && raw?.models) || [];

  let modelId = requestedModelId;
  if (!modelId) {
    if (typeof raw === "string") modelId = raw;
    else if (typeof raw === "object") modelId = raw.defaultModel ?? raw.models?.[0]?.id;
    if (!modelId) modelId = "gpt-4o-mini";
  }

  const entry = modelList.find((model) => model.id === modelId);
  const providerKey = entry?.provider;
  const providerConfig = providerKey && aiConfig.providers?.[providerKey];

  const baseUrl = (
    (providerConfig && providerConfig.baseUrl) ||
    aiConfig.baseUrl ||
    "https://api.openai.com/v1"
  ).replace(/\/$/, "");

  const apiKey =
    (providerConfig && providerConfig.apiKey) || aiConfig.apiKey || process.env?.OPENAI_API_KEY;

  return { model: modelId, baseUrl, apiKey };
}

function safeUrlOrigin(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return value;
  }
}

export interface DocsServerLoadResult {
  tree: ReturnType<typeof loadDocsNavTree>;
  flatPages: PageNode[];
  url: string;
  title: string;
  /** Frontmatter title the layout renders when the theme enables `ui.page.generatedTitle`. */
  generatedTitle?: string;
  /** The page title with `metadata.titleTemplate` applied, for `<title>`. */
  documentTitle: string;
  description?: string;
  ogImage?: string;
  openGraph?: PageFrontmatter["openGraph"];
  twitter?: PageFrontmatter["twitter"];
  /** Whether the rendered MDX body already opens with the frontmatter description. */
  descriptionInBody?: boolean;
  rawContent: string;
  readingTime?: number | null;
  readingTimeFormat?: "long" | "short";
  sourcePath: string;
  entry?: string;
  locale?: string;
  slug?: string;
  previousPage: PageNode | null;
  nextPage: PageNode | null;
  editOnGithub?: string;
  /** Absent when the page has no known date, for example from a shallow clone. */
  lastModified?: string;
  structuredData: string;
}

/**
 * A page as a docs UI renders it, on the server and in the browser: the load result without the
 * page's Markdown source. The source can be most of a page's weight, and the rendered page never
 * reads it, so it stays out of the HTML's inline data and the client navigation response. Markdown
 * stays available from the page's `.md` URL.
 */
export type FarmDocsPageData = Omit<DocsServerLoadResult, "rawContent">;

/** The page data a docs UI receives, without the Markdown source that only the server reads. */
export function toFarmDocsPageData(data: DocsServerLoadResult): FarmDocsPageData {
  const { rawContent: _rawContent, ...page } = data;
  return page;
}

export interface DocsServer {
  load: (input: { pathname: string; locale?: string }) => Promise<DocsServerLoadResult>;
  GET: (context: { request: Request }) => Promise<Response>;
  HEAD: (context: { request: Request }) => Promise<Response>;
  POST: (context: { request: Request }) => Promise<Response>;
  MCP: DocsMcpHttpHandlers;
  /** Handle a Farm Web Request, or return null when it is not a docs route. */
  handle: (request: Request) => Promise<Response | null>;
  /** The docs MCP endpoint, when MCP is enabled. */
  mcpServer?: { name: string; version: string; route: string; description?: string };
}

interface FarmDocsRuntimeFont {
  className?: string;
  variable?: string;
  style?: {
    fontFamily?: string;
  };
  preloads?: readonly { href: string; type: string }[];
}

interface FarmDocsRuntimeFonts {
  body?: FarmDocsRuntimeFont;
  code?: FarmDocsRuntimeFont;
}

/** What a docs UI renders a page from. */
export interface FarmDocsPageProps {
  config: DocsConfig;
  data: FarmDocsPageData;
}

/**
 * The app renderer's server module, as Farm reads it from `renderer.server`: the exports a docs
 * UI needs to build a page with it and write the page's HTML.
 */
export interface FarmDocsServerRenderer {
  name: string;
  createElement(type: unknown, props?: unknown, ...children: unknown[]): unknown;
  renderToString(element: unknown): string | Promise<string>;
  /**
   * The script a renderer such as Solid hydrates against. The docs document writes it into the
   * head, as Farm does on the app's own pages.
   */
  generateHydrationScript?(): string;
}

/** The app renderer's client module, as Farm reads it from `renderer.client`. */
export interface FarmDocsClientRenderer {
  createElement(type: unknown, props?: unknown, ...children: unknown[]): unknown;
  hydrateRoot(container: Element, element: unknown): { unmount(): void };
}

/** What the server passes a docs UI's `renderFarmDocsPage()`. */
export interface FarmDocsPageRenderInput extends FarmDocsPageProps {
  /**
   * The app's renderer. Farm passes it from releases that run a docs UI written for any
   * renderer; a UI that builds its page with it says so when it is missing.
   */
  renderer?: FarmDocsServerRenderer;
}

/** What Farm passes a docs UI's `hydrateFarmDocs()` in the browser. */
export interface FarmDocsHydrateInput extends FarmDocsPageProps {
  /** The docs config module, when the server flagged values its JSON copy dropped. */
  configModule?: unknown;
  /**
   * The app's renderer. Farm passes it to a UI written for a renderer other than React, which
   * imports its own.
   */
  renderer?: FarmDocsClientRenderer;
}

/**
 * A docs UI: the module that renders docs pages, on the server and in the browser. This package
 * ships a React one. An app with another renderer names its own with `withDocs({ ui })`; the
 * docs engine (content, navigation, search, Markdown, llms.txt, MCP) stays this package's.
 */
export interface FarmDocsUIModule {
  /**
   * The HTML of a docs page's body. The server writes it into the page's `#farm-docs-root`
   * element, inside the document it renders around it.
   */
  renderFarmDocsPage(input: FarmDocsPageRenderInput): string | Promise<string>;
  /**
   * Attaches to the server's HTML in the browser. Farm calls it on a page the docs server
   * rendered. `createFarmDocsNavigator()` from `@farming-labs/farmjs/navigation` moves between
   * docs pages without reloading.
   */
  hydrateFarmDocs(input: FarmDocsHydrateInput): unknown;
  /** Loads what a page renders before it renders: on the server, and before hydrating. */
  loadFarmDocsPageModule?(data: FarmDocsPageData): Promise<void>;
}

/** The server's view of a UI module. React's renders through `FarmDocsPage`. */
type FarmDocsServerUIModule = Partial<FarmDocsUIModule> & {
  FarmDocsPage?: ComponentType<FarmDocsPageProps>;
};

let reactServerModules: Promise<[typeof import("react"), ReactDOMServerModule]> | undefined;

/**
 * The page body's HTML, from the UI's own renderer, or from React for a UI that exports a
 * `FarmDocsPage` component. React loads only then, so a UI with another renderer needs none.
 */
async function renderFarmDocsUI(
  ui: FarmDocsServerUIModule,
  props: FarmDocsPageProps,
  loadRenderer: (() => Promise<FarmDocsServerRenderer>) | undefined,
): Promise<{ markup: string; hydrationScript?: string; solidRenderId?: string }> {
  if (typeof ui.renderFarmDocsPage === "function") {
    const renderer = loadRenderer ? await loadRenderer() : undefined;
    const markup = await ui.renderFarmDocsPage(renderer ? { ...props, renderer } : props);
    return {
      markup,
      hydrationScript: renderer?.generateHydrationScript?.(),
      solidRenderId: renderer?.name === "solid" ? "" : undefined,
    };
  }
  if (typeof ui.FarmDocsPage === "function") {
    reactServerModules ??= Promise.all([import("react"), import("react-dom/server")]);
    const [React, ReactDOMServer] = await reactServerModules;
    return {
      markup: await renderFarmDocsMarkup(
        ReactDOMServer,
        React.createElement(ui.FarmDocsPage, props),
      ),
    };
  }
  throw new Error(
    "The docs UI module exports neither renderFarmDocsPage() nor a FarmDocsPage component. " +
      "Export renderFarmDocsPage() from the module withDocs({ ui }) names.",
  );
}

export interface FarmDocsRuntimeHandlerOptions {
  /** Application root used to resolve the configured content directory. */
  rootDir?: string;
  /** Browser entry that hydrates the adapter-rendered page. */
  clientEntry?: string;
  /** Stylesheets owned by the host application. */
  stylesheets?: readonly string[];
  /** Resolve the semantic fonts exported by the host application's layouts. */
  resolveLayoutFonts?: (
    pathname: string,
  ) => FarmDocsRuntimeFonts | undefined | Promise<FarmDocsRuntimeFonts | undefined>;
  /**
   * Loads the docs UI through the host's module pipeline, as the browser loads it. Farm passes
   * it from releases that run a UI written for any renderer.
   */
  loadUIModule?: () => Promise<FarmDocsServerUIModule>;
  /**
   * @deprecated Farm releases before `loadUIModule` pass the React UI with it. Read only when
   * `loadUIModule` is absent.
   */
  loadReactModule?: () => Promise<FarmDocsServerUIModule>;
  /**
   * Loads the app renderer's server module, which a UI's `renderFarmDocsPage()` receives as
   * `renderer`. Farm passes it from releases that run a UI written for any renderer.
   */
  loadRenderer?: () => Promise<FarmDocsServerRenderer>;
  /**
   * The content cannot change while this handler runs, as in a production
   * build. Navigation and the last-modified manifest are then read once
   * instead of on every request. Development leaves it off so edits show up.
   */
  immutableContent?: boolean;
  /**
   * Browser modules pages need before they hydrate, as public paths: `runtime` for every page,
   * and `pages` by the compiled Markdown's source path as the client build names it (for example
   * `/src/app/docs/guide/page.mdx`). They are listed as `<link rel="modulepreload">`, so the
   * browser downloads them alongside the client entry instead of discovering them one import at
   * a time. Farm passes them from a production build.
   */
  modulePreloads?: {
    runtime: readonly string[];
    pages: Readonly<Record<string, readonly string[]>>;
  };
  /**
   * Lists the docs MCP endpoint in the host's `/.well-known/ai-catalog.json`. Farm passes
   * it from versions that serve the AI catalog; older hosts leave it out.
   */
  registerMCPServer?: (server: {
    name: string;
    version: string;
    title?: string;
    description?: string;
    path: `/${string}`;
  }) => () => void;
  /**
   * Builds the response for a rendered page from its HTML. Farm's production server passes it,
   * so the response keeps the HTML string and Farm writes the page without reading the body
   * back and encoding it again. Hosts without it get a plain `Response`.
   */
  createHtmlResponse?: (html: string, init: ResponseInit) => Response;
  /**
   * Whether one of the app's path guards (middleware, an auth integration's protected routes)
   * covers a pathname. Farm passes it when the adapter declares the `guarded-pages`
   * capability: a page it covers stays out of search, `llms.txt`, the sitemap, MCP, Ask AI and
   * the content feed, which answer without running the guard, and its Markdown answers only on
   * a request whose own path the guard covers.
   */
  isPathGuarded?: (pathname: string) => boolean;
}

type ContentFileMap = Record<string, string>;

interface FarmDocsNavigationItem {
  label?: string;
  title?: string;
  slug?: string;
  href?: string;
  icon?: string;
  children?: FarmDocsNavigationItem[];
  items?: FarmDocsNavigationItem[];
}

function navigationItemName(item: FarmDocsNavigationItem): string {
  return item.label?.trim() || item.title?.trim() || item.slug?.trim() || "Documentation";
}

function navigationItemUrl(item: FarmDocsNavigationItem, entry: string): string | undefined {
  if (item.href?.trim()) return item.href.trim();
  if (typeof item.slug !== "string") return undefined;
  const slug = item.slug.replace(/^\/+|\/+$/g, "");
  return farmDocsLink(entry, slug);
}

function navTreeFromNavigation(config: Record<string, any>, entry: string): NavTree | null {
  const configured = config.navigation?.sidebar;
  if (!Array.isArray(configured) || configured.length === 0) return null;
  const flat = config.sidebar?.flat === true;
  const defaultOpen = flat || config.theme?.name === "fumadocs-pixel-border";

  function toNode(item: FarmDocsNavigationItem): NavNode | null {
    const children = item.children ?? item.items ?? [];
    const name = navigationItemName(item);
    const url = navigationItemUrl(item, entry);

    if (children.length > 0) {
      const mappedChildren = children.map(toNode).filter((node): node is NavNode => node !== null);
      return {
        type: "folder",
        name,
        ...(defaultOpen ? { defaultOpen: true } : {}),
        ...(flat ? { collapsible: false } : {}),
        ...(item.icon ? { icon: item.icon } : {}),
        ...(url
          ? {
              index: {
                type: "page" as const,
                name,
                url,
                ...(item.icon ? { icon: item.icon } : {}),
              },
            }
          : {}),
        children: mappedChildren,
      };
    }

    if (!url) return null;
    return {
      type: "page",
      name,
      url,
      ...(item.icon ? { icon: item.icon } : {}),
    };
  }

  return {
    name:
      typeof config.nav?.title === "string" && config.nav.title.trim()
        ? config.nav.title.trim()
        : "Docs",
    children: configured
      .map((item: FarmDocsNavigationItem) => toNode(item))
      .filter((node: NavNode | null): node is NavNode => node !== null),
  };
}

function resolvePreloadedContent(value: unknown): ContentFileMap | null {
  if (!value || typeof value !== "object") return null;

  const entries = Object.entries(value as Record<string, unknown>);
  const normalized: ContentFileMap = {};

  for (const [key, entryValue] of entries) {
    if (typeof entryValue === "string") {
      normalized[key] = entryValue;
      continue;
    }

    if (
      entryValue &&
      typeof entryValue === "object" &&
      typeof (entryValue as { default?: unknown }).default === "string"
    ) {
      normalized[key] = (entryValue as { default: string }).default;
      continue;
    }

    return null;
  }

  return normalized;
}

function stripMarkdownText(content: string): string {
  return content
    .replace(/^(import|export)\s.*$/gm, "")
    .replace(/<[^>]+\/>/g, "")
    .replace(/<\/?[A-Z][^>]*>/g, "")
    .replace(/<\/?[a-z][^>]*>/g, "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*{1,3}|_{1,3})(.*?)\1/g, "$2")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^>\s+/gm, "")
    .replace(/^[-*_]{3,}\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function markdownStartsWithDescription(content: string, description?: string): boolean {
  if (!description?.trim()) return false;

  const withoutLeadingTitle = content
    .trimStart()
    .replace(/^#\s+[^\r\n]+(?:\r?\n|$)/, "")
    .trimStart();
  const firstBlock = withoutLeadingTitle.split(/\r?\n\s*\r?\n/, 1)[0] ?? "";
  const normalize = (value: string) => stripMarkdownText(value).replace(/\s+/g, " ").trim();

  return normalize(firstBlock) === normalize(description);
}

function normalizePathSegment(value: string): string {
  return value.replace(/^\/+|\/+$/g, "");
}

function joinPathParts(...parts: string[]): string {
  return parts
    .map((part) => normalizePathSegment(part))
    .filter(Boolean)
    .join("/");
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, "/");
}

function buildDirPrefix(contentDir: string, rootDir: string): string {
  const rel = path.isAbsolute(contentDir)
    ? toPosixPath(path.relative(rootDir, contentDir))
    : toPosixPath(contentDir);
  const normalized = normalizePathSegment(rel);
  return normalized ? `/${normalized}/` : "/";
}

function toSourcePath(contentDir: string, relPath: string, rootDir: string): string {
  const base = path.isAbsolute(contentDir)
    ? toPosixPath(path.relative(rootDir, contentDir))
    : toPosixPath(contentDir);
  return `/${joinPathParts(base, toPosixPath(relPath))}`;
}

function navTreeFromMap(
  contentMap: ContentFileMap,
  dirPrefix: string,
  entry: string,
  ordering?: "alphabetical" | "numeric" | OrderingItem[],
): NavTree {
  interface DirInfo {
    parts: string[];
    title: string;
    url?: string;
    icon?: string;
    folderIndexBehavior?: "link" | "toggle" | "hidden";
    order: number;
  }

  const pages: DirInfo[] = [];

  for (const key of Object.keys(contentMap)) {
    if (!key.startsWith(dirPrefix)) continue;

    const rel = key.slice(dirPrefix.length);
    const segments = rel.split("/");
    const fileName = segments.pop()!;
    if (fileName === "agent.md" || (!fileName.endsWith(".md") && !fileName.endsWith(".mdx"))) {
      continue;
    }

    const base = fileName.replace(/\.(md|mdx)$/, "");
    const isIndex = base === "page" || base === "index";

    const { data } = matter(contentMap[key]);
    const pageParts = isIndex ? segments : [...segments, base];
    const slug = pageParts.join("/");
    const url = farmDocsPageUrl(entry, slug);
    const fallbackTitle =
      pageParts.length > 0
        ? pageParts[pageParts.length - 1]
            .replace(/-/g, " ")
            .replace(/\b\w/g, (char) => char.toUpperCase())
        : "Documentation";

    pages.push({
      parts: pageParts,
      title: (data.title as string) ?? fallbackTitle,
      // An agent-only page has no human projection, so it never becomes a sidebar link.
      url: resolveDocsPageAudience(data.audience) ? undefined : url,
      icon: data.icon as string | undefined,
      folderIndexBehavior: resolvePageSidebarFolderIndexBehavior(data.sidebar),
      order: typeof data.order === "number" ? data.order : Infinity,
    });
  }

  pages.sort((a, b) => {
    if (a.parts.length !== b.parts.length) return a.parts.length - b.parts.length;
    return a.parts.join("/").localeCompare(b.parts.join("/"));
  });

  // Preserve the sorted traversal and first-page-wins index precedence while
  // looking up children and descendants without repeatedly scanning every page.
  const pageByParts = new Map<string, DirInfo>();
  const childrenByParts = new Map<string, Set<string>>();
  for (const page of pages) {
    const key = JSON.stringify(page.parts);
    if (!pageByParts.has(key)) pageByParts.set(key, page);
    for (let depth = 0; depth < page.parts.length; depth++) {
      const parentKey = JSON.stringify(page.parts.slice(0, depth));
      let slugs = childrenByParts.get(parentKey);
      if (!slugs) {
        slugs = new Set();
        childrenByParts.set(parentKey, slugs);
      }
      slugs.add(page.parts[depth]);
    }
  }

  const children: NavNode[] = [];
  const rootInfo = pageByParts.get("[]");
  if (rootInfo?.url) {
    children.push({
      type: "page",
      name: rootInfo.title,
      url: rootInfo.url!,
      icon: rootInfo.icon,
    });
  }

  const orderingIndexes = new Map<OrderingItem[], Map<string, OrderingItem>>();

  function findSlugOrder(parentParts: string[]): OrderingItem[] | undefined {
    if (!Array.isArray(ordering)) return undefined;
    let items: OrderingItem[] = ordering;
    for (const part of parentParts) {
      let index = orderingIndexes.get(items);
      if (!index) {
        index = new Map();
        for (const item of items) {
          if (!index.has(item.slug)) index.set(item.slug, item);
        }
        orderingIndexes.set(items, index);
      }
      const found = index.get(part);
      if (!found?.children) return undefined;
      items = found.children;
    }
    return items;
  }

  function buildLevel(parentParts: string[]): NavNode[] {
    const depth = parentParts.length;

    const directSlugs = [...(childrenByParts.get(JSON.stringify(parentParts)) ?? [])];

    const directChildren = directSlugs.map((slug) => {
      const parts = [...parentParts, slug];
      const page = pageByParts.get(JSON.stringify(parts));
      return {
        parts,
        title:
          page?.title ?? slug.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase()),
        url: page?.url,
        icon: page?.icon,
        folderIndexBehavior: page?.folderIndexBehavior,
        order: page?.order ?? Infinity,
      };
    });

    const slugOrder = findSlugOrder(parentParts);

    if (slugOrder) {
      const slugMap = new Set(slugOrder.map((item) => item.slug));
      const ordered: DirInfo[] = [];
      const childrenBySlug = new Map(directChildren.map((child) => [child.parts[depth], child]));
      for (const item of slugOrder) {
        const match = childrenBySlug.get(item.slug);
        if (match) ordered.push(match);
      }
      for (const child of directChildren) {
        if (!slugMap.has(child.parts[depth])) ordered.push(child);
      }

      return ordered.flatMap((child): NavNode[] => {
        const hasGrandChildren = childrenByParts.has(JSON.stringify(child.parts));

        if (hasGrandChildren) {
          const folderChildren = buildLevel(child.parts);
          if (folderChildren.length === 0 && !child.url) return [];
          return [
            {
              type: "folder",
              name: child.title,
              icon: child.icon,
              ...(child.url
                ? {
                    index: {
                      type: "page" as const,
                      name: child.title,
                      url: child.url,
                      icon: child.icon,
                    },
                  }
                : {}),
              folderIndexBehavior: child.folderIndexBehavior,
              children: folderChildren,
            },
          ];
        }

        if (!child.url) return [];
        return [{ type: "page", name: child.title, url: child.url, icon: child.icon }];
      });
    }

    if (ordering === "numeric") {
      directChildren.sort((a, b) => a.order - b.order);
    }

    return directChildren.flatMap((child): NavNode[] => {
      const hasGrandChildren = childrenByParts.has(JSON.stringify(child.parts));

      if (hasGrandChildren) {
        const folderChildren = buildLevel(child.parts);
        if (folderChildren.length === 0 && !child.url) return [];
        return [
          {
            type: "folder",
            name: child.title,
            icon: child.icon,
            ...(child.url
              ? {
                  index: {
                    type: "page" as const,
                    name: child.title,
                    url: child.url,
                    icon: child.icon,
                  },
                }
              : {}),
            folderIndexBehavior: child.folderIndexBehavior,
            children: folderChildren,
          },
        ];
      }

      if (!child.url) return [];
      return [{ type: "page", name: child.title, url: child.url, icon: child.icon }];
    });
  }

  children.push(...buildLevel([]));
  return { name: "Docs", children };
}

function searchIndexFromMap(
  contentMap: ContentFileMap,
  dirPrefix: string,
  entry: string,
  locale?: string,
  sitemapManifest?: ReturnType<typeof readDocsSitemapManifestFromContentMap>,
): ContentPage[] {
  const pages: ContentPage[] = [];

  for (const key of Object.keys(contentMap)) {
    if (!key.startsWith(dirPrefix)) continue;

    const rel = key.slice(dirPrefix.length);
    const segments = rel.split("/");
    const fileName = segments.pop()!;
    if (fileName === "agent.md") continue;
    const base = fileName.replace(/\.(md|mdx)$/, "");
    const isIdx = base === "page" || base === "index";

    const raw = contentMap[key];
    const { data, content } = matter(raw);
    const humanRawContent = resolveDocsAudienceMdxContent(content, "human");
    const pageAgentRawContent = resolveDocsAudienceMdxContent(content, "agent");
    const related = normalizeDocsRelated(data.related);
    const slug = isIdx ? segments.join("/") : [...segments, base].join("/");
    const url = farmDocsPageUrl(entry, slug);
    const manifestLastmod =
      (locale
        ? resolveDocsSitemapPageLastmod(
            sitemapManifest,
            `${url}?lang=${encodeURIComponent(locale)}`,
          )
        : undefined) ?? resolveDocsSitemapPageLastmod(sitemapManifest, url);
    const agentDoc = isIdx ? readAgentDocFromMap(contentMap, dirPrefix, slug) : undefined;
    const fallbackTitle = isIdx
      ? segments.length > 0
        ? segments[segments.length - 1]
            .replace(/-/g, " ")
            .replace(/\b\w/g, (char) => char.toUpperCase())
        : "Documentation"
      : base.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());

    pages.push({
      slug,
      url,
      title: (data.title as string) ?? fallbackTitle,
      ...(resolveDocsPageAudience(data.audience) ? { audience: "agent" as const } : {}),
      description: data.description as string | undefined,
      ...(related.length > 0 ? { related } : {}),
      agent: normalizePageAgentFrontmatter(data.agent),
      okf: normalizeDocsOkfTrustMetadataInput(data.okf),
      icon: data.icon as string | undefined,
      lastmod: normalizeDocsFrontmatterLastmod(data.lastmod),
      locale: typeof data.locale === "string" ? data.locale : undefined,
      framework: typeof data.framework === "string" ? data.framework : undefined,
      version: typeof data.version === "string" ? data.version : undefined,
      tags: Array.isArray(data.tags)
        ? data.tags.filter((tag): tag is string => typeof tag === "string")
        : undefined,
      content: stripMarkdownText(humanRawContent),
      rawContent: humanRawContent,
      ...(manifestLastmod ? { lastModified: `${manifestLastmod}T00:00:00.000Z` } : {}),
      ...(pageAgentRawContent !== humanRawContent
        ? {
            agentFallbackContent: stripMarkdownText(pageAgentRawContent),
            agentFallbackRawContent: pageAgentRawContent,
          }
        : {}),
      ...agentDoc,
    });
  }

  return pages;
}

function readAgentDocFromMap(contentMap: ContentFileMap, dirPrefix: string, slug: string) {
  const key = slug ? `${dirPrefix}${slug}/agent.md` : `${dirPrefix}agent.md`;
  const raw = contentMap[key];
  if (!raw) return undefined;

  const { content } = matter(stripGeneratedAgentProvenance(raw));
  const agentRawContent = resolveDocsAudienceMdxContent(content, "agent");
  return {
    agentContent: stripMarkdownText(agentRawContent),
    agentRawContent,
  };
}

function findPageInMap(contentMap: ContentFileMap, dirPrefix: string, slug: string) {
  const candidates = slug
    ? [
        `${dirPrefix}${slug}.md`,
        `${dirPrefix}${slug}.mdx`,
        `${dirPrefix}${slug}/page.md`,
        `${dirPrefix}${slug}/page.mdx`,
        `${dirPrefix}${slug}/index.md`,
        `${dirPrefix}${slug}/index.mdx`,
      ]
    : [
        `${dirPrefix}page.md`,
        `${dirPrefix}page.mdx`,
        `${dirPrefix}index.md`,
        `${dirPrefix}index.mdx`,
      ];

  for (const key of candidates) {
    if (key.endsWith("/agent.md")) continue;
    const raw = contentMap[key];
    if (raw) {
      return {
        raw,
        relPath: key.slice(dirPrefix.length),
      };
    }
  }

  return null;
}

type RootAgentDocuments = Readonly<Record<string, string>> | undefined;

function readRootSkillDocument(
  contentMap: ContentFileMap | null,
  rootDir: string,
  rootDocuments: RootAgentDocuments,
): string | null {
  if (contentMap) {
    for (const key of ["/skill.md", "skill.md", "./skill.md"]) {
      const raw = contentMap[key];
      if (typeof raw === "string") return raw;
    }
  }
  if (typeof rootDocuments?.["skill.md"] === "string") return rootDocuments["skill.md"];

  const candidate = path.join(rootDir, "skill.md");
  try {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return fs.readFileSync(candidate, "utf-8");
    }
  } catch {
    return null;
  }

  return null;
}

function readRootAgentsDocument(
  contentMap: ContentFileMap | null,
  rootDir: string,
  rootDocuments: RootAgentDocuments,
): string | null {
  if (contentMap) {
    for (const key of [
      "/AGENTS.md",
      "AGENTS.md",
      "./AGENTS.md",
      "/AGENT.md",
      "AGENT.md",
      "./AGENT.md",
    ]) {
      const raw = contentMap[key];
      if (typeof raw === "string") return raw;
    }
  }

  for (const fileName of ["AGENTS.md", "AGENT.md"]) {
    if (typeof rootDocuments?.[fileName] === "string") return rootDocuments[fileName];
  }

  for (const fileName of ["AGENTS.md", "AGENT.md"]) {
    const candidate = path.join(rootDir, fileName);
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return fs.readFileSync(candidate, "utf-8");
      }
    } catch {
      continue;
    }
  }

  return null;
}

/** Site-wide files the runtime answers, outside its entry and its API. */
const FARM_DOCS_PUBLIC_PATHS: ReadonlySet<string> = new Set([
  "/llms.txt",
  "/llms-full.txt",
  "/.well-known/llms.txt",
  "/.well-known/llms-full.txt",
  "/sitemap.xml",
  "/sitemap.md",
  "/robots.txt",
  "/skill.md",
  "/AGENTS.md",
  "/AGENT.md",
  "/agent.md",
  "/.well-known/api-catalog",
  "/.well-known/agent.json",
  "/.well-known/agent",
  "/.well-known/agent-card.json",
  "/.well-known/agent-skills/index.json",
  "/.well-known/skills/index.json",
  "/.well-known/skill.md",
  "/.well-known/sitemap.md",
  "/.well-known/AGENTS.md",
  "/.well-known/AGENT.md",
]);

/** Where `resolveDocsStandardsDiscoveryRequest` finds Agent Skills files below the index. */
const FARM_DOCS_DISCOVERY_PREFIXES = ["/.well-known/agent-skills", "/.well-known/skills"];

interface FarmDocsRuntimeRoutes {
  docsPath: string;
  apiPath: string;
  /** `null` when the API reference is off, and the path belongs to the app. */
  apiReferencePath: string | null;
  mcpRoutes: ReadonlySet<string>;
}

/** The paths `createDocsServer` answers for a config, which `listFarmDocsRoutes` lists too. */
function resolveFarmDocsRuntimeRoutes(
  config: Record<string, any>,
  mcpRoute: string,
): FarmDocsRuntimeRoutes {
  const configuredApiRoute =
    typeof config.cloud?.apiRoute === "string" && config.cloud.apiRoute.trim()
      ? config.cloud.apiRoute
      : undefined;
  const configuredApiReferencePath =
    config.apiReference &&
    typeof config.apiReference === "object" &&
    typeof config.apiReference.path === "string"
      ? config.apiReference.path
      : "api-reference";
  return {
    docsPath: farmDocsPath(config),
    apiPath: `/${String(configuredApiRoute ?? "api/docs").replace(/^\/+|\/+$/g, "")}`,
    // Unconfigured, the path belongs to the app, as with the other framework integrations.
    apiReferencePath: resolveApiReferenceConfig(config.apiReference).enabled
      ? `/${configuredApiReferencePath.replace(/^\/+|\/+$/g, "")}`
      : null,
    mcpRoutes: new Set(
      [mcpRoute, "/mcp", "/.well-known/mcp"].map((route) =>
        route === "/" ? route : route.replace(/\/+$/, ""),
      ),
    ),
  };
}

export function createDocsServer(config: Record<string, any>): DocsServer {
  const entry = farmDocsPath(config).slice(1);
  const analytics = config.analytics;
  const observability = config.observability;
  // Docs Cloud delivery is a network round trip, and a response that waits for it is slower by
  // that much. Inside a Farm request, send the event with after(): Farm sends the response
  // first and keeps a serverless invocation alive until delivery settles. A handler called
  // outside a Farm request delivers before returning, as before.
  async function emitAnalytics(event: DocsAnalyticsEventInput): Promise<void> {
    const recorded = { ...event, timestamp: event.timestamp ?? new Date().toISOString() };
    try {
      after(() => emitDocsAnalyticsEvent(analytics, recorded));
      return;
    } catch {
      // Not inside a Farm request lifecycle.
    }
    await emitDocsAnalyticsEvent(analytics, recorded);
  }
  const ordering = config.ordering;
  const contentDirBase = config.contentDir ?? config.entry ?? "docs";
  const rootDir = path.resolve((config.rootDir as string | undefined) ?? process.cwd());
  // Production builds snapshot the configured skills and root agent documents into these
  // (agent-skills.ts), because a deployed function does not contain the project's files.
  const preloadedAgentSkills = config._preloadedAgentSkills ?? bundledAgentSkills;
  const rootAgentDocuments: RootAgentDocuments =
    config._preloadedRootDocuments ?? bundledRootDocuments;
  // The default MCP server version: the build's snapshot, else the app's package.json
  // (development, or a server started beside the project), else the docs default.
  const appVersion = bundledAppVersion ?? readDocsAppVersion(rootDir);
  let publishedAgentSkills: ReturnType<typeof resolveConfiguredAgentSkills> | undefined;
  function getPublishedAgentSkills() {
    publishedAgentSkills ??= Array.isArray(preloadedAgentSkills)
      ? Promise.resolve(preloadedAgentSkills)
      : resolveConfiguredAgentSkills(config.agent?.skills, { rootDir });
    return publishedAgentSkills;
  }
  const preloaded = resolvePreloadedContent(config._preloadedContent);
  // Set by the Farm production handler: content is fixed for the process, so
  // the navigation scan (every file's frontmatter) and the manifest are read once.
  const immutableContent = config._immutableContent === true;
  const shareIndexes = immutableContent || !!preloaded;
  // The host's path guards (Farm's `isPathGuarded`). A guard decides who reads a page at its
  // own URL; every surface below that answers without running it leaves the page out.
  const isPathGuarded =
    typeof config._isPathGuarded === "function"
      ? (config._isPathGuarded as (pathname: string) => boolean)
      : undefined;
  const navTreeByContentDir = new Map<string, NavTree>();
  const lastModifiedManifestByContentDir = new Map<
    string,
    ReturnType<typeof readFarmDocsLastModifiedManifest>
  >();
  function readNavTree(contentDirAbs: string): NavTree {
    if (!immutableContent) return loadDocsNavTree(contentDirAbs, entry, ordering);
    let tree = navTreeByContentDir.get(contentDirAbs);
    if (!tree) {
      tree = loadDocsNavTree(contentDirAbs, entry, ordering);
      navTreeByContentDir.set(contentDirAbs, tree);
    }
    return tree;
  }
  function readLastModifiedManifest(contentDirAbs: string) {
    if (!immutableContent) return readFarmDocsLastModifiedManifest(contentDirAbs);
    if (!lastModifiedManifestByContentDir.has(contentDirAbs)) {
      lastModifiedManifestByContentDir.set(
        contentDirAbs,
        readFarmDocsLastModifiedManifest(contentDirAbs),
      );
    }
    return lastModifiedManifestByContentDir.get(contentDirAbs) ?? null;
  }
  const preloadedSitemapManifest = readDocsSitemapManifestFromContentMap(preloaded);
  const i18n = resolveDocsI18n(config.i18n);

  const githubRaw = config.github as string | GithubConfigObj | undefined;
  const githubRepo =
    typeof githubRaw === "string"
      ? githubRaw.replace(/\/$/, "")
      : githubRaw?.url.replace(/\/$/, "");
  const githubBranch = typeof githubRaw === "object" ? (githubRaw.branch ?? "main") : "main";
  const githubEditUrl = typeof githubRaw === "object" ? githubRaw.editUrl : undefined;
  const githubDirectory =
    typeof githubRaw === "object" ? githubRaw.directory?.replace(/^\/|\/$/g, "") : undefined;
  const readingTimeOptions = resolveReadingTimeOptions(config.readingTime);

  const aiConfig: AIConfigObj = { enabled: false, ...config.ai };
  if (config.apiKey && !aiConfig.apiKey) {
    aiConfig.apiKey = config.apiKey as string;
  }

  function normalizePathname(pathname: string): string {
    const trimmed = pathname.replace(/\/+$/, "");
    return trimmed || "/";
  }

  function resolveContentDirRel(locale?: string | null): string {
    if (!locale) return contentDirBase;
    if (path.isAbsolute(contentDirBase)) return path.join(contentDirBase, locale);
    return joinPathParts(contentDirBase, locale);
  }

  function resolveContextFromPath(pathname: string, locale?: string) {
    const match = entry
      ? resolveDocsPath(normalizePathname(pathname), entry)
      : { slug: normalizePathname(pathname).replace(/^\/+/, ""), entryPath: "" };
    const contentDirRel = resolveContentDirRel(locale);
    return {
      ...match,
      locale,
      contentDirRel,
      requestPages: undefined as ContentPage[] | undefined,
      contentDirAbs: path.isAbsolute(contentDirRel)
        ? contentDirRel
        : path.resolve(rootDir, contentDirRel),
      dirPrefix: buildDirPrefix(contentDirRel, rootDir),
    };
  }

  function resolveLocaleFromRequest(request: Request): string | undefined {
    if (!i18n) return undefined;
    const url = new URL(request.url);
    const direct = resolveDocsLocale(url.searchParams, i18n);
    if (direct) return direct;

    const referrer = request.headers.get("referer") ?? request.headers.get("referrer");
    if (referrer) {
      try {
        const refUrl = new URL(referrer);
        const fromRef = resolveDocsLocale(refUrl.searchParams, i18n);
        if (fromRef) return fromRef;
      } catch {
        // ignore malformed referrer URLs
      }
    }

    return i18n.defaultLocale;
  }

  function resolveContextFromRequest(request: Request) {
    const locale = resolveLocaleFromRequest(request);
    const url = new URL(request.url);
    const pathnameParam = url.searchParams.get("pathname");
    const referrer = request.headers.get("referer") ?? request.headers.get("referrer");
    let refPath: string | undefined;
    if (referrer) {
      try {
        refPath = new URL(referrer).pathname;
      } catch {
        refPath = undefined;
      }
    }
    const pathname = pathnameParam ?? refPath ?? `/${entry}`;
    return resolveContextFromPath(pathname, locale);
  }

  async function load({ pathname, locale }: { pathname: string; locale?: string }) {
    const resolvedLocale =
      (i18n && locale && i18n.locales.includes(locale) ? locale : undefined) ?? i18n?.defaultLocale;
    const ctx = resolveContextFromPath(pathname, resolvedLocale);
    const configuredNavigation = navTreeFromNavigation(config, entry);
    const tree = applySidebarFolderIndexBehavior(
      configuredNavigation ??
        (preloaded
          ? navTreeFromMap(preloaded, ctx.dirPrefix, entry, ordering)
          : readNavTree(ctx.contentDirAbs)),
      {
        sidebar: config.sidebar,
        defaultBehavior: "link",
      },
    );
    const flatPages = flattenNavTree(tree);

    const slug = farmDocsSourceSlug(ctx.slug);
    if (slug === null) {
      throw Object.assign(new Error(`Page not found: ${pathname}`), { status: 404 });
    }
    const isIndex = slug === "";
    const currentUrl = farmDocsPageUrl(entry, slug);

    let raw: string;
    let relPath: string;
    let lastModified: string | undefined;
    let lastModifiedIso: string | undefined;

    if (preloaded) {
      const result = findPageInMap(preloaded, ctx.dirPrefix, slug);
      if (!result) {
        const error = new Error(`Page not found: /${entry}/${slug}`) as Error & { status?: number };
        error.status = 404;
        throw error;
      }

      raw = result.raw;
      relPath = result.relPath;
      const manifestLastmod = resolveDocsSitemapPageLastmod(preloadedSitemapManifest, currentUrl);
      lastModified = formatDocsLastModifiedDate(manifestLastmod ?? new Date())!;
      lastModifiedIso = manifestLastmod ? `${manifestLastmod}T00:00:00.000Z` : undefined;
    } else {
      let filePath: string | null = null;
      relPath = "";

      if (isIndex) {
        for (const name of ["page.md", "page.mdx", "index.md", "index.mdx"]) {
          const candidate = path.join(ctx.contentDirAbs, name);
          if (fs.existsSync(candidate)) {
            filePath = candidate;
            relPath = name;
            break;
          }
        }
      } else {
        const candidates = [
          path.join(ctx.contentDirAbs, `${slug}.md`),
          path.join(ctx.contentDirAbs, `${slug}.mdx`),
          path.join(ctx.contentDirAbs, slug, "page.md"),
          path.join(ctx.contentDirAbs, slug, "page.mdx"),
          path.join(ctx.contentDirAbs, slug, "index.md"),
          path.join(ctx.contentDirAbs, slug, "index.mdx"),
        ];

        for (const candidate of candidates) {
          if (path.basename(candidate) === "agent.md") continue;
          if (fs.existsSync(candidate)) {
            filePath = candidate;
            relPath = path.relative(ctx.contentDirAbs, candidate);
            break;
          }
        }
      }

      if (!filePath) {
        const error = new Error(`Page not found: /${entry}/${slug}`) as Error & { status?: number };
        error.status = 404;
        throw error;
      }

      raw = fs.readFileSync(filePath, "utf-8");
      lastModifiedIso = resolveFarmDocsSourceLastModified(
        ctx.contentDirAbs,
        filePath,
        readLastModifiedManifest(ctx.contentDirAbs),
      );
      lastModified = lastModifiedIso ? formatDocsLastModifiedDate(lastModifiedIso) : undefined;
    }

    const { data, content } = matter(raw);
    // Agent-only pages have no HTML page; agents read them at `{page}.md`.
    if (resolveDocsPageAudience(data.audience)) {
      const error = new Error(`Page not found: /${entry}/${slug}`) as Error & {
        status?: number;
        audience?: "agent";
      };
      error.status = 404;
      // The page exists for agents: hosts must answer 404 rather than try their own routes.
      error.audience = "agent";
      throw error;
    }
    const humanRawContent = resolveDocsAudienceMdxContent(content, "human");
    const readingTime = resolvePageReadingTime(data, humanRawContent, {
      enabledByDefault: readingTimeOptions.enabled,
      wordsPerMinute: readingTimeOptions.wordsPerMinute,
      includeCode: readingTimeOptions.includeCode,
    });

    const currentIndex = flatPages.findIndex((page) => page.url === currentUrl);
    const previousPage = currentIndex > 0 ? flatPages[currentIndex - 1] : null;
    const nextPage = currentIndex < flatPages.length - 1 ? flatPages[currentIndex + 1] : null;

    let editOnGithub: string | undefined;
    if (githubRepo) {
      const contentPath = normalizePathSegment(
        path.isAbsolute(ctx.contentDirRel)
          ? toPosixPath(path.relative(rootDir, ctx.contentDirRel))
          : toPosixPath(ctx.contentDirRel),
      );
      const configuredDirectory = normalizePathSegment(githubDirectory ?? "");
      const sourceDirectory =
        configuredDirectory &&
        (contentPath === configuredDirectory || contentPath.startsWith(`${configuredDirectory}/`))
          ? contentPath
          : joinPathParts(configuredDirectory, contentPath);
      const sourcePath = joinPathParts(sourceDirectory, toPosixPath(relPath));
      editOnGithub = githubEditUrl
        ? formatGithubEditUrl(githubEditUrl, sourcePath)
        : `${githubRepo}/edit/${githubBranch}/${sourcePath}`;
    }

    const fallbackTitle = isIndex
      ? "Documentation"
      : (slug.split("/").pop()?.replace(/-/g, " ") ?? "Documentation");

    const title = (data.title as string) ?? fallbackTitle;
    const generatedTitle = resolveGeneratedPageTitle(config.theme, data, humanRawContent);
    const description = data.description as string | undefined;
    const descriptionInBody = markdownStartsWithDescription(humanRawContent, description);
    const structuredData = renderDocsPageStructuredDataJson({
      title,
      description,
      url: currentUrl,
      baseUrl: resolveDocsMetadataBaseUrl(config as any),
      entry,
      dateModified: lastModifiedIso,
      agent: normalizePageAgentFrontmatter(data.agent),
    });

    return {
      tree,
      flatPages,
      url: currentUrl,
      title,
      generatedTitle,
      documentTitle: resolveTitle(title, config.metadata),
      description,
      ...pageSocialFrontmatter(data),
      descriptionInBody,
      rawContent: humanRawContent,
      readingTime,
      readingTimeFormat: readingTimeOptions.format,
      sourcePath: toSourcePath(ctx.contentDirRel, relPath, rootDir),
      entry,
      locale: ctx.locale,
      ...(isIndex ? {} : { slug }),
      previousPage,
      nextPage,
      editOnGithub,
      ...(lastModified ? { lastModified } : {}),
      structuredData,
    };
  }

  const searchIndexByEntry = new Map<string, ContentPage[]>();
  const apiOperationPagesByLocale = new Map<
    string,
    ReturnType<typeof buildApiReferenceOperationPagesAsync>
  >();

  const publicSearchIndexByEntry = new Map<string, ContentPage[]>();

  // Until a request needs the whole index, a production server reads only the
  // Markdown pages requested. The file list comes from disk, never from a URL.
  type Source = DocsContentFile & { page?: ContentPage };
  const filesByContentDir = new Map<string, Source[]>();

  function createSourceReader(contentDir: string) {
    const manifest = readLastModifiedManifest(contentDir);
    const lastModified = (file: string) =>
      resolveFarmDocsSourceLastModified(contentDir, file, manifest);
    return (file: Source): ContentPage => {
      if (file.page) return file.page;
      const page = readDocsContentFile(file, lastModified);
      // Search, llms and MCP must never expose the server's filesystem layout.
      page.sourcePath = toPosixPath(path.relative(contentDir, file.path));
      file.page = page;
      return page;
    };
  }

  /** Every page, guarded ones included: only a request a guard covered may read one. */
  function getAllPages(ctx: ReturnType<typeof resolveContextFromPath>) {
    const key = ctx.locale ?? "__default__";
    const cached = shareIndexes ? searchIndexByEntry.get(key) : ctx.requestPages;
    if (cached) return cached;
    const dir = ctx.contentDirAbs;
    const index = preloaded
      ? searchIndexFromMap(preloaded, ctx.dirPrefix, entry, ctx.locale, preloadedSitemapManifest)
      : (filesByContentDir.get(dir) ?? listDocsContentFiles(dir, entry)).map(
          createSourceReader(dir),
        );
    if (shareIndexes) searchIndexByEntry.set(key, index);
    else ctx.requestPages = index;
    filesByContentDir.delete(dir);
    return index;
  }

  function findMarkdownPage(ctx: ReturnType<typeof resolveContextFromPath>, requestedPath: string) {
    if (preloaded || !immutableContent || searchIndexByEntry.has(ctx.locale ?? "__default__")) {
      return findDocsMarkdownPage(entry || "/", getAllPages(ctx), requestedPath);
    }
    const dir = ctx.contentDirAbs;
    let files = filesByContentDir.get(dir);
    if (!files) {
      files = listDocsContentFiles(dir, entry);
      filesByContentDir.set(dir, files);
    }
    const file = findDocsMarkdownPage(entry || "/", files, requestedPath);
    return file ? createSourceReader(dir)(file) : null;
  }

  /**
   * The pages anonymous surfaces list: search, `llms.txt`, the sitemap, MCP, Ask AI and the
   * content feed answer without running the app's guards, so a guarded page stays out of them.
   */
  function getSearchIndex(ctx: ReturnType<typeof resolveContextFromPath>) {
    if (!isPathGuarded) return getAllPages(ctx);
    const key = ctx.locale ?? "__default__";
    const cached = publicSearchIndexByEntry.get(key);
    if (cached) return cached;
    const index = getAllPages(ctx).filter((page) => !isPathGuarded(page.url));
    if (shareIndexes) publicSearchIndexByEntry.set(key, index);
    return index;
  }

  /** The navigation tree without the pages a guard covers, for surfaces that skip the guard. */
  function withoutGuardedNavigation<T extends { children: NavNode[] }>(tree: T): T {
    if (!isPathGuarded) return tree;
    const guarded = isPathGuarded;
    const filterNodes = (nodes: NavNode[]): NavNode[] =>
      nodes.flatMap((node): NavNode[] => {
        if (node.type === "page") return guarded(node.url) ? [] : [node];
        const index = node.index && !guarded(node.index.url) ? node.index : undefined;
        const children = filterNodes(node.children);
        if (!index && children.length === 0) return [];
        return [{ ...node, index, children }];
      });
    return { ...tree, children: filterNodes(tree.children) };
  }

  function getApiOperationSearchPages(
    ctx: ReturnType<typeof resolveContextFromPath>,
    baseUrl: string,
  ) {
    const key = `${ctx.locale ?? "__default__"}\0${baseUrl}`;
    const cached = apiOperationPagesByLocale.get(key);
    if (cached) return cached;
    const next = buildApiReferenceOperationPagesAsync(config as DocsConfig, {
      framework: "farmjs",
      rootDir,
      baseUrl,
      locale: ctx.locale,
    });
    if (shareIndexes) apiOperationPagesByLocale.set(key, next);
    return next;
  }

  const llmsSiteTitle =
    typeof config.nav === "object" && typeof config.nav?.title === "string"
      ? config.nav.title
      : "Documentation";

  const llmsTxtConfig = config.llmsTxt as
    | boolean
    | {
        enabled?: boolean;
        apiCatalog?: boolean;
        baseUrl?: string;
        siteTitle?: string;
        siteDescription?: string;
        maxChars?: { mode?: "warn" | "error" | "off"; chars?: number };
        sections?: Array<{
          title: string;
          description?: string;
          match: string | string[];
          maxChars?: { mode?: "warn" | "error" | "off"; chars?: number };
        }>;
      }
    | undefined;

  const llmsBaseUrl = typeof llmsTxtConfig === "object" ? (llmsTxtConfig.baseUrl ?? "") : "";
  const markdownMetadataBaseUrl = resolveDocsMetadataBaseUrl(config as any);
  const contentChangesConfig = resolveDocsContentChangesConfig(config.agent?.contentChanges, {
    staticExport: config.staticExport === true,
  });
  const contentChangeFeed = createDocsContentChangeFeed(config.agent?.contentChanges);
  const llmsTitle =
    typeof llmsTxtConfig === "object" ? (llmsTxtConfig.siteTitle ?? llmsSiteTitle) : llmsSiteTitle;
  const llmsDesc = typeof llmsTxtConfig === "object" ? llmsTxtConfig.siteDescription : undefined;
  const llmsEnabled =
    llmsTxtConfig !== false &&
    !(llmsTxtConfig && typeof llmsTxtConfig === "object" && llmsTxtConfig.enabled === false);
  const apiCatalogEnabled = typeof llmsTxtConfig !== "object" || llmsTxtConfig.apiCatalog !== false;
  const configuredApiRoute =
    typeof config.cloud?.apiRoute === "string" && config.cloud.apiRoute.trim()
      ? config.cloud.apiRoute
      : undefined;
  const discoveryLinkHeader = getDocsDiscoveryLinkHeader({
    includeApiCatalog: apiCatalogEnabled,
    includeAgentCard: Boolean(config.agent?.a2a),
  });
  const agentManifestLinkHeader = getDocsAgentManifestLinkHeader(discoveryLinkHeader);
  const openapiDiscovery = resolveApiReferenceOpenApiDiscovery(config.apiReference);
  const mcpConfig = resolveDocsMcpConfig(config.mcp, {
    defaultName: llmsTitle,
    defaultVersion: appVersion,
  });
  const farmDocsRoutes = resolveFarmDocsRuntimeRoutes(config, mcpConfig.route);
  const agentFeedbackConfig = resolveDocsAgentFeedbackConfig(config.feedback);
  const agentFeedbackDiscovery = {
    enabled: agentFeedbackConfig.enabled,
    route: "/api/docs?feedback=agent",
    schemaRoute: "/api/docs?feedback=agent&schema=1",
  };

  const llmsCache = new Map<
    string | undefined,
    { apiRoute: string; baseUrl: string; content: ReturnType<typeof renderDocsLlmsTxt> }
  >();

  function trackTelemetryRequest(request: Request) {
    emitDocsTelemetryProjectEvent(config, {
      framework: "farmjs",
      request,
    });

    const surface = inferDocsTelemetryAgentSurface(request, {
      entry,
      llmsTxt: config.llmsTxt,
      feedback: config.feedback,
    });

    if (!surface) return;

    emitDocsTelemetryAgentSurfaceEvent(config, {
      framework: "farmjs",
      request,
      surface,
    });
  }

  async function getLlmsContent(
    ctx: ReturnType<typeof resolveContextFromPath>,
    apiRoute: string,
    baseUrl: string,
  ) {
    const cached = llmsCache.get(ctx.locale);
    if (cached?.apiRoute === apiRoute && cached.baseUrl === baseUrl) return cached.content;

    const operationPages = await getApiOperationSearchPages(ctx, baseUrl);
    const next = renderDocsLlmsTxt([...getSearchIndex(ctx), ...operationPages], {
      siteTitle: llmsTitle,
      siteDescription: llmsDesc,
      baseUrl: llmsBaseUrl,
      apiRoute,
      maxChars: typeof llmsTxtConfig === "object" ? llmsTxtConfig.maxChars : undefined,
      sections: typeof llmsTxtConfig === "object" ? llmsTxtConfig.sections : undefined,
      openapi: withDocsOpenApiOperationCounts(openapiDiscovery, operationPages),
      apiCatalog: apiCatalogEnabled,
    } as any);
    if (shareIndexes) llmsCache.set(ctx.locale, { apiRoute, baseUrl, content: next });
    return next;
  }

  function resolveLocaleForMcp(locale?: string): string | undefined {
    if (!i18n) return undefined;
    if (locale && i18n.locales.includes(locale)) return locale;
    return i18n.defaultLocale;
  }

  function getMarkdownRepresentation(
    ctx: ReturnType<typeof resolveContextFromPath>,
    requestedPath: string,
    origin: string | undefined,
    requestPathname: string,
  ) {
    const found = findMarkdownPage(ctx, requestedPath);
    // A guarded page's Markdown answers only where its guard ran: at its own URL, or at a `.md`
    // URL the guard also covers. The API's `?format=markdown` and an uncovered `.md` do not.
    const page =
      found && isPathGuarded?.(found.url) && !isPathGuarded(requestPathname) ? null : found;
    return page
      ? {
          document: renderDocsMarkdownDocument(page, {
            origin,
            sitemap: config.sitemap,
            okf: config.agent?.okf,
          }),
          lastModified: resolveDocsRetrievalLastModified(page, "agent"),
          access: page.agent?.access,
        }
      : null;
  }

  function createDiscoveryOptions(
    origin: string,
    apiRoute: string,
    openapi: Parameters<typeof withDocsOpenApiOperationCounts>[0] = openapiDiscovery,
  ) {
    return {
      origin,
      entry,
      apiRoute,
      docsPath: config.docsPath,
      apiCatalog: apiCatalogEnabled,
      i18n,
      search: config.search,
      contentChanges: contentChangesConfig.enabled,
      mcp: mcpConfig,
      feedback: agentFeedbackDiscovery,
      llms: {
        enabled: llmsEnabled,
        apiCatalog: apiCatalogEnabled,
        baseUrl: llmsBaseUrl || undefined,
        siteTitle: llmsTitle,
        siteDescription: llmsDesc,
        maxChars: typeof llmsTxtConfig === "object" ? llmsTxtConfig.maxChars : undefined,
        sections: typeof llmsTxtConfig === "object" ? llmsTxtConfig.sections : undefined,
      },
      sitemap: config.sitemap,
      robots: config.robots,
      openapi,
      markdown: {
        acceptHeader: true,
      },
    } as any;
  }

  async function resolveStandardsResponse(
    request: Request,
    url: URL,
    discoveryOptions: ReturnType<typeof createDiscoveryOptions>,
  ): Promise<Response | null> {
    const resolved = resolveDocsStandardsDiscoveryRequest(url, {
      apiRoute: discoveryOptions.apiRoute,
    });
    if (!resolved) return null;
    const method = request.method.toUpperCase();
    const needsSkill = (method === "GET" || method === "HEAD") && resolved.kind !== "api-catalog";

    return createDocsStandardsDiscoveryResponse({
      request,
      ...discoveryOptions,
      preferredSkillDocument: needsSkill
        ? readRootSkillDocument(preloaded, rootDir, rootAgentDocuments)
        : null,
      fallbackSkillDocument: needsSkill ? renderDocsSkillDocument(discoveryOptions) : "",
      publishedSkills: needsSkill ? await getPublishedAgentSkills() : [],
      agentCard: config.agent?.a2a,
      apiCatalogOpenapi: config.agent?.apiCatalog?.openapi,
    });
  }

  async function GET(event: { request: Request }): Promise<Response> {
    trackTelemetryRequest(event.request);
    const ctx = resolveContextFromRequest(event.request);
    const url = new URL(event.request.url);
    const isHeadRequest = event.request.method.toUpperCase() === "HEAD";
    const requestApiRoute = resolveDocsRequestApiRoute(url, configuredApiRoute);

    if (isDocsConfigRequest(url)) {
      return new Response(JSON.stringify(buildDocsConfigMap(config as any), null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=0, s-maxage=3600",
          "X-Robots-Tag": "noindex",
        },
      });
    }

    if (isDocsDiagnosticsRequest(url)) {
      return new Response(
        JSON.stringify(
          buildDocsDiagnostics(config as any, {
            adapter: "farmjs",
            entry,
            apiRoute: requestApiRoute,
            i18n,
            mcp: mcpConfig,
            feedback: agentFeedbackDiscovery,
            openapi: openapiDiscovery,
          }),
          null,
          2,
        ),
        {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=0, s-maxage=3600",
            "X-Robots-Tag": "noindex",
          },
        },
      );
    }

    const discoveryApiRoute = requestApiRoute;
    const standardsRequest = resolveDocsStandardsDiscoveryRequest(url, {
      apiRoute: discoveryApiRoute,
    });
    const needsOperationDiscovery =
      standardsRequest?.kind === "api-catalog" ||
      isDocsAgentDiscoveryRequest(url, { apiRoute: discoveryApiRoute });
    const discoveryOperationPages = needsOperationDiscovery
      ? await getApiOperationSearchPages(ctx, markdownMetadataBaseUrl || url.origin)
      : [];
    const discoveryOptions = createDiscoveryOptions(
      url.origin,
      discoveryApiRoute,
      needsOperationDiscovery
        ? withDocsOpenApiOperationCounts(openapiDiscovery, discoveryOperationPages)
        : openapiDiscovery,
    );
    const standardsDiscoveryResponse = await resolveStandardsResponse(
      event.request,
      url,
      discoveryOptions,
    );
    if (standardsDiscoveryResponse) return standardsDiscoveryResponse;

    if (isDocsAgentDiscoveryRequest(url, { apiRoute: discoveryApiRoute })) {
      const fullSpec = buildDocsAgentDiscoverySpec({
        ...discoveryOptions,
        publishedSkills: [
          await resolveDocsPublishedAgentSkill({
            preferredDocument: readRootSkillDocument(preloaded, rootDir, rootAgentDocuments),
            fallbackDocument: renderDocsSkillDocument(discoveryOptions),
          }),
          ...(await getPublishedAgentSkills()),
        ],
        agentCard: config.agent?.a2a,
      });
      const compact = url.searchParams.get("profile") === "compact";
      const spec = compact ? compactDocsAgentDiscoverySpec(fullSpec) : fullSpec;
      const content = `${JSON.stringify(spec, null, compact ? undefined : 2)}\n`;
      return createDocsCacheableResponse({
        request: event.request,
        content,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
          "X-Robots-Tag": "noindex",
          Link: agentManifestLinkHeader,
        },
      });
    }

    if (isDocsContentChangesRequest(url)) {
      if (!contentChangesConfig.enabled) {
        return new Response("Not Found", {
          status: 404,
          headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex" },
        });
      }
      return createDocsContentChangesHttpResponse({
        request: event.request,
        feed: contentChangeFeed,
        pages: getSearchIndex(ctx),
        search: config.search,
        locale: ctx.locale,
        baseUrl: markdownMetadataBaseUrl || url.origin,
      });
    }

    if (isApiReferenceOpenApiRequest(url)) {
      if (!openapiDiscovery.enabled) {
        return new Response("Not Found", {
          status: 404,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Robots-Tag": "noindex",
          },
        });
      }

      if (isHeadRequest) {
        return new Response(null, {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=0, s-maxage=3600",
            "X-Robots-Tag": "noindex",
          },
        });
      }

      const document = await buildApiReferenceOpenApiDocumentAsync(config as any, {
        framework: "farmjs",
        rootDir,
        baseUrl: url.origin,
        version: url.searchParams.get("version")?.trim() || undefined,
      });

      return new Response(JSON.stringify(document, null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=0, s-maxage=3600",
          "X-Robots-Tag": "noindex",
        },
      });
    }

    const agentFeedbackRequest = resolveDocsAgentFeedbackRequest(url, agentFeedbackConfig);
    if (agentFeedbackRequest) {
      if (agentFeedbackRequest.kind === "submit") {
        return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
          status: 405,
          headers: {
            Allow: "POST",
            "Content-Type": "application/json; charset=utf-8",
          },
        });
      }

      return new Response(
        isHeadRequest ? null : JSON.stringify(agentFeedbackConfig.schema, null, 2),
        {
          headers: {
            "Content-Type": "application/schema+json; charset=utf-8",
            "Cache-Control": "public, max-age=0, s-maxage=3600",
            "X-Robots-Tag": "noindex",
          },
        },
      );
    }

    if (
      isDocsAgentsRequest(url, { apiRoute: discoveryApiRoute }) ||
      resolveDocsAgentsFormat(url) === "agents"
    ) {
      const content =
        readRootAgentsDocument(preloaded, rootDir, rootAgentDocuments) ??
        renderDocsAgentsDocument(discoveryOptions);
      return createDocsCacheableResponse({
        request: event.request,
        content,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Cache-Control": "public, max-age=0, s-maxage=3600",
          "X-Robots-Tag": "noindex",
          Link: discoveryLinkHeader,
        },
      });
    }

    if (
      isDocsSkillRequest(url, { apiRoute: discoveryApiRoute }) ||
      resolveDocsSkillFormat(url) === "skill"
    ) {
      const content =
        readRootSkillDocument(preloaded, rootDir, rootAgentDocuments) ??
        renderDocsSkillDocument(discoveryOptions);
      return createDocsCacheableResponse({
        request: event.request,
        content,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Cache-Control": "public, max-age=0, s-maxage=3600",
          "X-Robots-Tag": "noindex",
          Link: discoveryLinkHeader,
        },
      });
    }

    if (resolveDocsSitemapRequest(url, config.sitemap, { apiRoute: discoveryApiRoute })) {
      const sitemapResponse = createDocsSitemapResponse({
        request: event.request,
        apiRoute: discoveryApiRoute,
        sitemap: config.sitemap,
        entry,
        siteTitle: llmsTitle,
        baseUrl: llmsBaseUrl || url.origin,
        pages: getSearchIndex(ctx),
        manifest: preloadedSitemapManifest ?? readDocsSitemapManifest(rootDir, config.sitemap),
      });
      if (sitemapResponse) return sitemapResponse;
    }

    const robotsResponse = createDocsRobotsResponse({
      agentCard: Boolean(config.agent?.a2a),
      request: event.request,
      entry,
      apiCatalog: apiCatalogEnabled,
      sitemap: config.sitemap,
      baseUrl: llmsBaseUrl || url.origin,
      robots: config.robots,
    });
    if (robotsResponse) return robotsResponse;

    const operationMarkdownResponse = await createApiReferenceOperationMarkdownResponse(
      config as DocsConfig,
      {
        request: event.request,
        framework: "farmjs",
        rootDir,
        baseUrl: url.origin,
        origin: markdownMetadataBaseUrl || url.origin,
        locale: ctx.locale,
        apiRoute: discoveryApiRoute,
        get pages() {
          return getSearchIndex(ctx);
        },
        operationPages: () =>
          getApiOperationSearchPages(ctx, markdownMetadataBaseUrl || url.origin),
        sitemap: config.sitemap,
        okf: config.agent?.okf,
      },
    );
    if (operationMarkdownResponse) return operationMarkdownResponse;

    const markdownRequest = resolveDocsMarkdownRequest(entry || "/", url, event.request, {
      apiRoute: discoveryApiRoute,
    });
    if (markdownRequest) {
      const markdownOrigin = markdownMetadataBaseUrl || url.origin;
      const representation = getMarkdownRepresentation(
        ctx,
        markdownRequest.requestedPath,
        markdownOrigin,
        url.pathname,
      );
      return createDocsMarkdownResponse({
        request: event.request,
        apiRoute: discoveryApiRoute,
        document: representation?.document ?? null,
        entry: entry || "/",
        requestedPath: markdownRequest.requestedPath,
        origin: markdownOrigin,
        locale: ctx.locale,
        lastModified: representation?.lastModified,
        access: representation?.access,
        // Only a missing document needs the other pages for recovery suggestions.
        pages: representation?.document ? undefined : getSearchIndex(ctx),
        sitemap: config.sitemap,
      });
    }

    const llmsRequest = resolveDocsLlmsTxtRequest(url, llmsTxtConfig, entry, {
      apiRoute: discoveryApiRoute,
    });
    if (llmsRequest) {
      if (!llmsEnabled) {
        return new Response("Not Found", {
          status: 404,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Robots-Tag": "noindex",
          },
        });
      }

      const selected = selectDocsLlmsTxtContent(
        await getLlmsContent(ctx, requestApiRoute, markdownMetadataBaseUrl || url.origin),
        llmsRequest,
      );
      if (!selected) {
        return new Response("Not Found", {
          status: 404,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Robots-Tag": "noindex",
          },
        });
      }

      const budgetIssue = getDocsLlmsTxtMaxCharsIssue(
        selected.label,
        selected.content,
        selected.maxChars,
      );
      if (budgetIssue?.mode === "error") {
        return new Response(budgetIssue.message, {
          status: 500,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Robots-Tag": "noindex",
          },
        });
      }
      if (budgetIssue?.mode === "warn") {
        console.warn(`[docs] ${budgetIssue.message}`);
      }

      return createDocsCacheableResponse({
        request: event.request,
        content: selected.content,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }

    const query = url.searchParams.get("query")?.trim();
    const audience = resolveDocsSearchAudience(url.searchParams.get("audience"));
    let searchRequest;
    try {
      searchRequest = resolveDocsSearchRequest(url.searchParams);
    } catch (error) {
      const searchError = resolveDocsSearchError(error);
      if (!searchError) throw error;
      return Response.json({ error: searchError }, { status: 400 });
    }
    const { filters, structured, explain, facets, facet, cursor, limit } = searchRequest;
    if (!query && !structured && !facets) {
      return new Response("[]", {
        headers: { "Content-Type": "application/json" },
      });
    }
    const operationPages = await getApiOperationSearchPages(
      ctx,
      markdownMetadataBaseUrl || url.origin,
    );
    const searchOptions = {
      pages: [...getSearchIndex(ctx), ...operationPages],
      query: query ?? "",
      search: resolveSearchRequestConfig(config.search, event.request.url, {
        localMcp: config.mcp,
      }),
      audience,
      filters,
      explain,
      locale: ctx.locale,
      pathname: url.searchParams.get("pathname") ?? undefined,
      siteTitle: llmsTitle,
      baseUrl: markdownMetadataBaseUrl || url.origin,
      syncBaseUrl: markdownMetadataBaseUrl ?? null,
      facet,
      cursor,
      limit,
    };
    const searchStartedAt = Date.now();
    let searchResponse;
    try {
      searchResponse = facets
        ? await buildDocsSearchFacets(searchOptions)
        : structured
          ? await performDocsSearchWithMetadata(searchOptions)
          : query
            ? await performDocsSearch(searchOptions)
            : [];
    } catch (error) {
      const searchError = resolveDocsSearchError(error);
      if (!searchError) throw error;
      return Response.json({ error: searchError }, { status: 400 });
    }
    if (facets) {
      return Response.json(searchResponse, {
        headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" },
      });
    }
    if (!query) {
      return Response.json(searchResponse);
    }

    const resultCount = Array.isArray(searchResponse)
      ? searchResponse.length
      : "resultCount" in searchResponse
        ? searchResponse.resultCount
        : searchResponse.matchedPageCount;
    await emitAnalytics({
      type: "api_search",
      source: "server",
      url: `${url.origin}${url.pathname}`,
      path: url.pathname,
      locale: ctx.locale,
      input: { query },
      properties: {
        queryLength: query.length,
        audience,
        resultCount,
        pathname: url.searchParams.get("pathname") ?? undefined,
        durationMs: Math.max(0, Date.now() - searchStartedAt),
      },
    });

    return new Response(JSON.stringify(searchResponse), {
      headers: { "Content-Type": "application/json" },
    });
  }

  const projectName = typeof config.nav?.title === "string" ? (config.nav.title as string) : null;
  const packageName = aiConfig.packageName;
  const docsUrl = aiConfig.docsUrl;

  function buildDefaultSystemPrompt(): string {
    const lines = [
      `You are a helpful documentation assistant${projectName ? ` for ${projectName}` : ""}.`,
      "Answer only from the provided documentation context.",
      "Prefer exact code/config snippets from the context when the question asks how to implement something.",
      "Cite the relevant documentation URL when you use a source.",
      "Use only URLs exactly as they appear in the context; do not invent placeholder domains.",
      'Never use placeholder package names or imports such as "your-auth-library", "your-package", "your-sdk", "replace-me", or "example-library". If the exact package or import is not in the context, do not include an import snippet.',
      "Be concise and accurate. If the answer is not in the context, say so honestly.",
      "Use markdown formatting for code examples and links.",
    ];
    if (packageName) {
      lines.push(
        `When showing import examples, use "${packageName}" as the package name and prefer exact imports copied from the documentation context.`,
      );
    }
    if (docsUrl) {
      lines.push(
        `When linking to documentation pages, use "${docsUrl}" as the base URL (e.g. ${docsUrl}/docs/get-started).`,
      );
    }
    return lines.join(" ");
  }

  const DEFAULT_SYSTEM_PROMPT = buildDefaultSystemPrompt();

  interface ChatMessage {
    role: "user" | "assistant" | "system";
    content: string;
  }

  async function POST(event: { request: Request }): Promise<Response> {
    trackTelemetryRequest(event.request);
    const requestUrl = new URL(event.request.url);
    const standardsDiscoveryResponse = await resolveStandardsResponse(
      event.request,
      requestUrl,
      createDiscoveryOptions(
        requestUrl.origin,
        resolveDocsRequestApiRoute(requestUrl, configuredApiRoute),
      ),
    );
    if (standardsDiscoveryResponse) return standardsDiscoveryResponse;

    const agentFeedbackRequest = resolveDocsAgentFeedbackRequest(requestUrl, agentFeedbackConfig);
    if (agentFeedbackRequest) {
      if (agentFeedbackRequest.kind === "schema") {
        return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
          status: 405,
          headers: {
            Allow: "GET",
            "Content-Type": "application/json; charset=utf-8",
          },
        });
      }

      const parsed = await parseDocsAgentFeedbackData(event.request);
      if (!parsed.ok) return parsed.response;

      const payloadError = validateDocsAgentFeedbackPayload(
        parsed.data.payload,
        agentFeedbackConfig.payloadSchema,
      );
      if (payloadError) return Response.json({ error: payloadError }, { status: 400 });

      if (!agentFeedbackConfig.onFeedback) {
        return Response.json({ ok: true, handled: false }, { status: 202 });
      }

      await agentFeedbackConfig.onFeedback(parsed.data);
      return Response.json({ ok: true, handled: true }, { status: 201 });
    }

    const requestStartedAt = Date.now();
    const trace = createDocsAgentTraceContext("ask-ai");
    const runSpanId = createDocsAgentTraceId("span");
    const traceBase = {
      source: "server" as const,
      traceId: trace.traceId,
      url: event.request.url,
      path: requestUrl.pathname,
    };

    async function emitTrace(traceEvent: DocsAgentTraceEventInput): Promise<void> {
      await emitDocsAgentTraceEvent(observability, {
        ...traceBase,
        ...traceEvent,
      });
    }

    async function emitRunError(
      reason: string,
      outputPreview: Record<string, unknown> = {},
    ): Promise<void> {
      const endedAt = new Date().toISOString();
      const elapsed = Math.max(0, Date.now() - requestStartedAt);
      const common = {
        name: "ask-ai",
        startedAt: trace.startedAt,
        endedAt,
        durationMs: elapsed,
        status: "error" as const,
        outputPreview: {
          reason,
          ...outputPreview,
        },
        metadata: { reason },
      };

      await emitTrace({ ...common, type: "error", parentSpanId: runSpanId });
      await emitTrace({ ...common, type: "run.error", spanId: runSpanId });
      await emitTrace({ ...common, type: "run.end", spanId: runSpanId });
    }

    await emitTrace({
      type: "run.start",
      name: "ask-ai",
      spanId: runSpanId,
      startedAt: trace.startedAt,
      durationMs: 0,
      status: "started",
      inputPreview: {
        method: event.request.method,
        path: requestUrl.pathname,
      },
    });

    if (!aiConfig.enabled) {
      await emitAnalytics({
        type: "api_ai_error",
        source: "server",
        url: event.request.url,
        path: requestUrl.pathname,
        properties: {
          reason: "disabled",
        },
      });
      await emitRunError("disabled", { status: 404 });
      return new Response(
        JSON.stringify({
          error: "AI is not enabled. Set `ai: { enabled: true }` in your docs config to enable it.",
        }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      );
    }

    const resolvedKey = aiConfig.apiKey ?? process.env?.OPENAI_API_KEY;

    if (!resolvedKey) {
      await emitAnalytics({
        type: "api_ai_error",
        source: "server",
        url: event.request.url,
        path: requestUrl.pathname,
        properties: {
          reason: "missing_api_key",
          durationMs: Math.max(0, Date.now() - requestStartedAt),
        },
      });
      await emitRunError("missing_api_key", { status: 500 });
      return new Response(
        JSON.stringify({
          error:
            "AI is enabled but no API key was found. Set `apiKey` in your docs config `ai` section or add OPENAI_API_KEY to your environment.",
        }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      );
    }

    const ctx = resolveContextFromRequest(event.request);

    let body: { messages?: ChatMessage[]; model?: string };
    try {
      body = await event.request.json();
    } catch {
      await emitAnalytics({
        type: "api_ai_error",
        source: "server",
        url: event.request.url,
        path: requestUrl.pathname,
        locale: ctx.locale,
        properties: {
          reason: "invalid_json",
          durationMs: Math.max(0, Date.now() - requestStartedAt),
        },
      });
      await emitRunError("invalid_json", { status: 400, locale: ctx.locale });
      return new Response(
        JSON.stringify({ error: "Invalid JSON body. Expected { messages: [...] }" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    const messages = body.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      await emitAnalytics({
        type: "api_ai_error",
        source: "server",
        url: event.request.url,
        path: requestUrl.pathname,
        locale: ctx.locale,
        properties: {
          reason: "missing_messages",
          durationMs: Math.max(0, Date.now() - requestStartedAt),
        },
      });
      await emitRunError("missing_messages", { status: 400, locale: ctx.locale });
      return new Response(
        JSON.stringify({ error: "messages array is required and must not be empty." }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    const lastUserMessage = [...messages].reverse().find((message) => message.role === "user");
    if (!lastUserMessage) {
      await emitAnalytics({
        type: "api_ai_error",
        source: "server",
        url: event.request.url,
        path: requestUrl.pathname,
        locale: ctx.locale,
        properties: {
          reason: "missing_user_message",
          messageCount: messages.length,
          durationMs: Math.max(0, Date.now() - requestStartedAt),
        },
      });
      await emitRunError("missing_user_message", {
        status: 400,
        locale: ctx.locale,
        messageCount: messages.length,
      });
      return new Response(JSON.stringify({ error: "At least one user message is required." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const maxResults = aiConfig.maxResults ?? 5;
    await emitTrace({
      type: "user.input",
      name: "ask-ai",
      parentSpanId: runSpanId,
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
      durationMs: 0,
      status: "success",
      locale: ctx.locale,
      inputPreview: {
        messageCount: messages.length,
        questionLength: lastUserMessage.content.length,
        requestedModel:
          typeof body.model === "string" && body.model.trim().length > 0
            ? body.model.trim()
            : undefined,
      },
    });
    const retrievalStartedAt = Date.now();
    const retrievalStartedAtIso = new Date().toISOString();
    const retrievalSpanId = createDocsAgentTraceId("span");
    await emitTrace({
      type: "retrieval.query",
      name: "docs-index",
      spanId: retrievalSpanId,
      parentSpanId: runSpanId,
      startedAt: retrievalStartedAtIso,
      status: "started",
      locale: ctx.locale,
      inputPreview: {
        queryLength: lastUserMessage.content.length,
        maxResults,
      },
    });
    const operationPages = await getApiOperationSearchPages(
      ctx,
      markdownMetadataBaseUrl || requestUrl.origin,
    );
    const retrieval = await buildDocsAskAIContext({
      pages: [...getSearchIndex(ctx), ...operationPages],
      query: lastUserMessage.content,
      search: resolveAskAISearchRequestConfig({
        search: config.search,
        useMcp: aiConfig.useMcp,
        mcpEndpoint: mcpConfig.route,
        mcpEnabled: mcpConfig.enabled,
        mcpSearchEnabled: mcpConfig.tools.searchDocs,
        requestUrl: event.request.url,
      }),
      locale: ctx.locale,
      pathname: requestUrl.searchParams.get("pathname") ?? undefined,
      siteTitle: llmsTitle,
      baseUrl: markdownMetadataBaseUrl || requestUrl.origin,
      syncBaseUrl: markdownMetadataBaseUrl ?? null,
      limit: maxResults,
    });
    const scored = retrieval.results;
    await emitTrace({
      type: "retrieval.result",
      name: "docs-index",
      parentSpanId: retrievalSpanId,
      startedAt: retrievalStartedAtIso,
      endedAt: new Date().toISOString(),
      durationMs: Math.max(0, Date.now() - retrievalStartedAt),
      status: "success",
      locale: ctx.locale,
      outputPreview: {
        resultCount: scored.length,
        urls: scored.slice(0, 5).map((doc) => doc.url),
      },
      metadata: { maxResults },
    });

    const promptStartedAt = Date.now();
    const promptStartedAtIso = new Date().toISOString();
    const promptSpanId = createDocsAgentTraceId("span");
    const context = retrieval.context;

    const systemPrompt = aiConfig.systemPrompt ?? DEFAULT_SYSTEM_PROMPT;
    const packageHintsPrompt = formatDocsAskAIPackageHints(retrieval.packageHints, packageName);
    const fullSystemPrompt = [systemPrompt, packageHintsPrompt].filter(Boolean).join("\n\n");
    const systemMessage: ChatMessage = {
      role: "system",
      content: context
        ? `${fullSystemPrompt}\n\n---\n\nDocumentation context:\n\n${context}`
        : fullSystemPrompt,
    };

    const llmMessages: ChatMessage[] = [
      systemMessage,
      ...messages.filter((message) => message.role !== "system"),
    ];
    await emitTrace({
      type: "prompt.build",
      name: "ask-ai.prompt",
      spanId: promptSpanId,
      parentSpanId: runSpanId,
      startedAt: promptStartedAtIso,
      endedAt: new Date().toISOString(),
      durationMs: Math.max(0, Date.now() - promptStartedAt),
      status: "success",
      locale: ctx.locale,
      inputPreview: {
        messageCount: messages.length,
        retrievedCount: scored.length,
      },
      outputPreview: {
        llmMessageCount: llmMessages.length,
        contextChars: context.length,
        systemMessageChars: systemMessage.content.length,
      },
    });

    const requestedModel =
      typeof body.model === "string" && body.model.trim().length > 0
        ? body.model.trim()
        : undefined;
    const resolved = resolveAIModelAndProvider(aiConfig, requestedModel);
    const finalKey = resolved.apiKey ?? resolvedKey;

    await emitAnalytics({
      type: "api_ai_request",
      source: "server",
      url: event.request.url,
      path: requestUrl.pathname,
      locale: ctx.locale,
      input: { question: lastUserMessage.content },
      properties: {
        messageCount: messages.length,
        questionLength: lastUserMessage.content.length,
        retrievedCount: scored.length,
        model: resolved.model,
      },
    });

    const modelStartedAt = Date.now();
    const modelStartedAtIso = new Date().toISOString();
    const modelSpanId = createDocsAgentTraceId("span");
    const providerOrigin = safeUrlOrigin(resolved.baseUrl);
    await emitTrace({
      type: "model.call",
      name: resolved.model,
      spanId: modelSpanId,
      parentSpanId: runSpanId,
      startedAt: modelStartedAtIso,
      status: "started",
      locale: ctx.locale,
      inputPreview: {
        messageCount: llmMessages.length,
        stream: true,
        providerOrigin,
      },
      metadata: { model: resolved.model },
    });

    let llmResponse: Response;
    try {
      llmResponse = await fetch(`${resolved.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${finalKey}`,
        },
        body: JSON.stringify({ model: resolved.model, stream: true, messages: llmMessages }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      await emitTrace({
        type: "model.error",
        name: resolved.model,
        parentSpanId: modelSpanId,
        startedAt: modelStartedAtIso,
        endedAt: new Date().toISOString(),
        durationMs: Math.max(0, Date.now() - modelStartedAt),
        status: "error",
        locale: ctx.locale,
        outputPreview: { message },
        metadata: { model: resolved.model, providerOrigin },
      });
      await emitAnalytics({
        type: "api_ai_error",
        source: "server",
        url: event.request.url,
        path: requestUrl.pathname,
        locale: ctx.locale,
        input: { question: lastUserMessage.content },
        properties: {
          reason: "llm_fetch_error",
          messageCount: messages.length,
          questionLength: lastUserMessage.content.length,
          retrievedCount: scored.length,
          model: resolved.model,
          durationMs: Math.max(0, Date.now() - requestStartedAt),
        },
      });
      await emitRunError("llm_fetch_error", {
        status: 502,
        locale: ctx.locale,
        messageCount: messages.length,
        questionLength: lastUserMessage.content.length,
        retrievedCount: scored.length,
        model: resolved.model,
      });
      return new Response(JSON.stringify({ error: "LLM API request failed." }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (!llmResponse.ok) {
      const errText = await llmResponse.text().catch(() => "Unknown error");
      await emitTrace({
        type: "model.error",
        name: resolved.model,
        parentSpanId: modelSpanId,
        startedAt: modelStartedAtIso,
        endedAt: new Date().toISOString(),
        durationMs: Math.max(0, Date.now() - modelStartedAt),
        status: "error",
        locale: ctx.locale,
        outputPreview: {
          status: llmResponse.status,
          errorChars: errText.length,
        },
        metadata: { model: resolved.model, providerOrigin },
      });
      await emitAnalytics({
        type: "api_ai_error",
        source: "server",
        url: event.request.url,
        path: requestUrl.pathname,
        locale: ctx.locale,
        input: { question: lastUserMessage.content },
        properties: {
          reason: "llm_error",
          status: llmResponse.status,
          messageCount: messages.length,
          questionLength: lastUserMessage.content.length,
          retrievedCount: scored.length,
          model: resolved.model,
          durationMs: Math.max(0, Date.now() - requestStartedAt),
        },
      });
      await emitRunError("llm_error", {
        status: 502,
        modelStatus: llmResponse.status,
        locale: ctx.locale,
        messageCount: messages.length,
        questionLength: lastUserMessage.content.length,
        retrievedCount: scored.length,
        model: resolved.model,
      });
      return new Response(
        JSON.stringify({ error: `LLM API error (${llmResponse.status}): ${errText}` }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }

    await emitAnalytics({
      type: "api_ai_response",
      source: "server",
      url: event.request.url,
      path: requestUrl.pathname,
      locale: ctx.locale,
      input: { question: lastUserMessage.content },
      properties: {
        messageCount: messages.length,
        questionLength: lastUserMessage.content.length,
        retrievedCount: scored.length,
        model: resolved.model,
        durationMs: Math.max(0, Date.now() - requestStartedAt),
      },
    });
    const responseEndedAt = new Date().toISOString();
    const modelDurationMs = Math.max(0, Date.now() - modelStartedAt);
    await emitTrace({
      type: "model.response",
      name: resolved.model,
      parentSpanId: modelSpanId,
      startedAt: modelStartedAtIso,
      endedAt: responseEndedAt,
      durationMs: modelDurationMs,
      status: "success",
      locale: ctx.locale,
      outputPreview: {
        status: llmResponse.status,
        stream: true,
        contentType: llmResponse.headers.get("content-type") ?? undefined,
      },
      metadata: { model: resolved.model, providerOrigin },
    });
    await emitTrace({
      type: "model.stream",
      name: resolved.model,
      parentSpanId: modelSpanId,
      startedAt: modelStartedAtIso,
      endedAt: responseEndedAt,
      durationMs: modelDurationMs,
      status: "success",
      locale: ctx.locale,
      outputPreview: { stream: true },
      metadata: { model: resolved.model },
    });
    const runDurationMs = Math.max(0, Date.now() - requestStartedAt);
    await emitTrace({
      type: "agent.final",
      name: "ask-ai",
      parentSpanId: runSpanId,
      startedAt: trace.startedAt,
      endedAt: new Date().toISOString(),
      durationMs: runDurationMs,
      status: "success",
      locale: ctx.locale,
      outputPreview: {
        stream: true,
        retrievedCount: scored.length,
      },
      metadata: { model: resolved.model },
    });
    await emitTrace({
      type: "run.end",
      name: "ask-ai",
      spanId: runSpanId,
      startedAt: trace.startedAt,
      endedAt: new Date().toISOString(),
      durationMs: runDurationMs,
      status: "success",
      locale: ctx.locale,
      outputPreview: {
        stream: true,
        retrievedCount: scored.length,
      },
      metadata: { model: resolved.model },
    });

    return new Response(llmResponse.body, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  }

  const mcpSiteTitle = typeof config.nav?.title === "string" ? config.nav.title : "Documentation";
  const mcpApiReference = resolveApiReferenceConfig(config.apiReference).mcp;
  const MCP = createDocsMcpHttpHandler({
    source: {
      entry,
      siteTitle: mcpSiteTitle,
      baseUrl: markdownMetadataBaseUrl || undefined,
      resolveLocale: resolveLocaleForMcp,
      getPages(locale) {
        const ctx = resolveContextFromPath(`/${entry}`, resolveLocaleForMcp(locale));
        return getSearchIndex(ctx);
      },
      getNavigation(locale) {
        const ctx = resolveContextFromPath(`/${entry}`, resolveLocaleForMcp(locale));
        return withoutGuardedNavigation(
          applySidebarFolderIndexBehavior(
            navTreeFromNavigation(config, entry) ??
              (preloaded
                ? navTreeFromMap(preloaded, ctx.dirPrefix, entry, ordering)
                : readNavTree(ctx.contentDirAbs)),
            {
              sidebar: config.sidebar,
              defaultBehavior: "link",
            },
          ),
        );
      },
      async getSkills(context) {
        const origin = context?.request
          ? new URL(context.request.url).origin
          : llmsBaseUrl || "http://localhost";
        const skillOptions = {
          origin,
          entry,
          apiRoute: configuredApiRoute,
          docsPath: config.docsPath,
          apiCatalog: apiCatalogEnabled,
          i18n,
          search: config.search,
          mcp: mcpConfig,
          feedback: agentFeedbackDiscovery,
          llms: {
            enabled: llmsEnabled,
            apiCatalog: apiCatalogEnabled,
            baseUrl: llmsBaseUrl || undefined,
            siteTitle: llmsTitle,
            siteDescription: llmsDesc,
          },
          sitemap: config.sitemap,
          robots: config.robots,
          openapi: openapiDiscovery,
        } as any;
        const rootSkill = await resolveDocsPublishedAgentSkill({
          preferredDocument: readRootSkillDocument(preloaded, rootDir, rootAgentDocuments),
          fallbackDocument: renderDocsSkillDocument(skillOptions),
        });
        return [rootSkill, ...(await getPublishedAgentSkills())];
      },
    },
    apiReference: {
      getPages(locale, context) {
        const ctx = resolveContextFromPath(`/${entry}`, resolveLocaleForMcp(locale));
        const baseUrl =
          markdownMetadataBaseUrl ||
          (context?.request
            ? new URL(context.request.url).origin
            : llmsBaseUrl || "http://localhost");
        return getApiOperationSearchPages(ctx, baseUrl);
      },
    },
    mcp: config.mcp,
    okf: config.agent?.okf,
    openapi: mcpApiReference
      ? {
          config: mcpApiReference,
          document: () =>
            buildApiReferenceOpenApiDocumentAsync(config as any, {
              framework: "farmjs",
              rootDir,
              baseUrl: markdownMetadataBaseUrl || undefined,
            }),
        }
      : undefined,
    contentChanges: config.agent?.contentChanges,
    evaluations: config.agent?.evaluations,
    feedback: config.feedback,
    contentChangeFeed,
    // The MCP handler emits a request event and a tool event per call. It hands each one,
    // inputs included, to emitAnalytics, which applies the site's analytics config when it
    // delivers, so an agent's answer does not wait on delivery either.
    analytics:
      analytics === false
        ? false
        : {
            cloud: false,
            console: false,
            includeInputs: true,
            onEvent: (event) => emitAnalytics(event),
          },
    telemetry: config.telemetry,
    telemetryFramework: "farmjs",
    observability,
    defaultName: mcpSiteTitle,
    defaultVersion: appVersion,
  });

  async function HEAD(event: { request: Request }): Promise<Response> {
    const response = await GET(event);
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }

  async function handle(request: Request): Promise<Response | null> {
    const method = request.method.toUpperCase();
    const url = new URL(request.url);
    const pathname = url.pathname === "/" ? "/" : url.pathname.replace(/\/+$/, "");
    const { docsPath, apiPath, apiReferencePath, mcpRoutes } = farmDocsRoutes;
    const isDocsRequest =
      (docsPath === "/" && (pathname.endsWith(".md") || acceptsDocsMarkdown(request))) ||
      pathname === docsPath ||
      pathname === `${docsPath}.md` ||
      pathname.startsWith(`${docsPath}/`) ||
      pathname === apiPath ||
      pathname.startsWith(`${apiPath}/`) ||
      (apiReferencePath !== null &&
        (pathname === apiReferencePath || pathname.startsWith(`${apiReferencePath}/`))) ||
      FARM_DOCS_PUBLIC_PATHS.has(pathname) ||
      Boolean(resolveDocsStandardsDiscoveryRequest(url, { apiRoute: configuredApiRoute }));

    // The MCP server card (SEP-2127) sits below each public MCP endpoint.
    if (mcpConfig.enabled && pathname.endsWith(DOCS_MCP_SERVER_CARD_SUFFIX)) {
      const endpoint = pathname.slice(0, -DOCS_MCP_SERVER_CARD_SUFFIX.length) || "/";
      if (mcpRoutes.has(endpoint)) {
        return createDocsMcpServerCardResponse(
          request,
          createDocsMcpServerCard({
            endpointUrl: `${url.origin}${endpoint}`,
            name: mcpConfig.name,
            version: mcpConfig.version,
            description: llmsDesc,
            websiteUrl: `${url.origin}${docsPath}`,
          }),
        );
      }
    }

    if (mcpConfig.enabled && mcpRoutes.has(pathname)) {
      if (method === "GET" || method === "POST" || method === "DELETE" || method === "OPTIONS") {
        return MCP[method]({ request });
      }
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, POST, DELETE, OPTIONS" },
      });
    }

    if (!isDocsRequest) return null;

    if (method === "GET") {
      const response = await GET({ request });
      return response.status === 404 ? null : response;
    }
    if (method === "HEAD") {
      const response = await HEAD({ request });
      return response.status === 404 ? null : response;
    }
    if (method === "POST") {
      const response = await POST({ request });
      return response.status === 404 ? null : response;
    }

    return null;
  }

  const mcpServer = mcpConfig.enabled
    ? {
        name: mcpConfig.name,
        version: mcpConfig.version,
        route: mcpConfig.route,
        ...(llmsDesc ? { description: llmsDesc } : {}),
      }
    : undefined;

  return { load, GET, HEAD, POST, MCP, handle, mcpServer };
}

function escapeDocumentText(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function serializeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Config fields that hold credentials. The page's config is public and the browser reads none of
 * them: an Algolia admin key there lets anyone rewrite or delete the site's search index.
 */
const CLIENT_CONFIG_CREDENTIAL_KEYS = new Set([
  "apiKey",
  "adminApiKey",
  "searchApiKey",
  "headers",
  "token",
  "accessToken",
  "secret",
  "clientSecret",
  "password",
]);

/**
 * `value` without credential fields at any depth. A value with none keeps its identity, so the
 * page can still leave a value that is the config module's own out of its JSON.
 */
function withoutCredentials(value: unknown, visiting = new Set<object>()): unknown {
  if (!value || typeof value !== "object" || visiting.has(value)) return value;
  if ("$$typeof" in value) return value;
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return value;
  visiting.add(value);
  try {
    if (Array.isArray(value)) {
      let copy: unknown[] | undefined;
      value.forEach((item, index) => {
        const next = withoutCredentials(item, visiting);
        if (next !== item) (copy ??= [...value])[index] = next;
      });
      return copy ?? value;
    }
    let copy: Record<string, unknown> | undefined;
    for (const [key, item] of Object.entries(value)) {
      if (CLIENT_CONFIG_CREDENTIAL_KEYS.has(key)) {
        copy ??= { ...value };
        delete copy[key];
        continue;
      }
      const next = withoutCredentials(item, visiting);
      if (next !== item) (copy ??= { ...value })[key] = next;
    }
    return copy ?? value;
  } finally {
    visiting.delete(value);
  }
}

function createClientDocsConfig(config: DocsConfig & Record<string, any>): Record<string, unknown> {
  const {
    rootDir: _rootDir,
    contentDir: _contentDir,
    _preloadedContent,
    _immutableContent,
    _isPathGuarded,
    _preloadedAgentSkills,
    _preloadedRootDocuments,
    socialImage,
    ...clientConfig
  } = config;

  return {
    ...(withoutCredentials(clientConfig) as Record<string, unknown>),
    ...(socialImage === false ? { socialImage: false } : {}),
  };
}

/**
 * Farm marks the config it hands the adapter with the docs config module's own values
 * (`Symbol.for("farm.docs.configModuleValues")`), from releases whose client runtime fills a
 * page's `configFromModule` keys from that module.
 */
const FARM_DOCS_CONFIG_MODULE_VALUES = Symbol.for("farm.docs.configModuleValues");

/**
 * Large config values the page can leave to the config module. The icons are the same on every
 * page (about 13 KB gzipped of farmjs.dev's 20 KB of page config), and the module that carries
 * them is one cached script.
 */
const FARM_DOCS_CONFIG_FROM_MODULE_KEYS = ["icons"] as const;

/**
 * The page's JSON copy of the config. When the browser imports the config module anyway (the
 * config holds what JSON drops), a value that is still the module's own, unchanged by farm.config
 * or the adapter, is left out and named in `configFromModule` for Farm to fill from the module.
 */
function splitClientDocsConfig(config: DocsConfig & Record<string | symbol, any>): {
  clientConfig: Record<string, unknown>;
  configModule: boolean;
  configFromModule: string[];
} {
  const clientConfig = createClientDocsConfig(config);
  const configModule = hasUnserializableValues(clientConfig);
  const moduleValues = config[FARM_DOCS_CONFIG_MODULE_VALUES] as
    | Record<string, unknown>
    | undefined;
  if (!configModule || !moduleValues || typeof moduleValues !== "object") {
    return { clientConfig, configModule, configFromModule: [] };
  }
  const configFromModule = FARM_DOCS_CONFIG_FROM_MODULE_KEYS.filter(
    (key) => clientConfig[key] !== undefined && clientConfig[key] === moduleValues[key],
  );
  for (const key of configFromModule) delete clientConfig[key];
  return { clientConfig, configModule, configFromModule };
}

function isDocsPageRequest(config: Record<string, any>, request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;

  const url = new URL(request.url);
  const pathname = url.pathname === "/" ? "/" : url.pathname.replace(/\/+$/, "");
  const docsPath = farmDocsPath(config);
  if (docsPath === "/") {
    const { apiPath, mcpRoutes, apiReferencePath } = resolveFarmDocsRuntimeRoutes(
      config,
      resolveDocsMcpConfig(config.mcp).route,
    );
    if (
      FARM_DOCS_PUBLIC_PATHS.has(pathname) ||
      mcpRoutes.has(pathname) ||
      [apiPath, apiReferencePath, ...FARM_DOCS_DISCOVERY_PREFIXES].some(
        (prefix) => prefix && (pathname === prefix || pathname.startsWith(`${prefix}/`)),
      )
    )
      return false;
  }
  const isPagePath =
    docsPath === "/"
      ? !pathname.endsWith(".md")
      : pathname === docsPath || pathname.startsWith(`${docsPath}/`);
  return isPagePath && !pathname.endsWith(".md");
}

function isHtmlDocsPageRequest(config: Record<string, any>, request: Request): boolean {
  if (!isDocsPageRequest(config, request)) return false;

  const accept = request.headers.get("accept")?.toLowerCase() ?? "";
  return !accept.includes("text/markdown");
}

function runtimeFontClasses(fonts: FarmDocsRuntimeFonts | undefined): string {
  return Array.from(
    new Set(
      [fonts?.body?.className, fonts?.body?.variable, fonts?.code?.variable].filter(
        (value): value is string => typeof value === "string" && value.length > 0,
      ),
    ),
  ).join(" ");
}

function runtimeFontStyle(fonts: FarmDocsRuntimeFonts | undefined): string {
  const declarations: string[] = [];
  const bodyFontFamily = fonts?.body?.style?.fontFamily?.trim();
  const codeFontFamily = fonts?.code?.style?.fontFamily?.trim();

  if (bodyFontFamily) {
    declarations.push(`--font-sans:${bodyFontFamily}`, `--fd-font-sans:${bodyFontFamily}`);
  }
  if (codeFontFamily) {
    declarations.push(`--font-mono:${codeFontFamily}`, `--fd-font-mono:${codeFontFamily}`);
  }

  return declarations.join(";");
}

function runtimeFontPreloads(fonts: FarmDocsRuntimeFonts | undefined): {
  markup: string;
  header: string;
} {
  const seen = new Set<string>();
  const values = [fonts?.body, fonts?.code].flatMap((font) => font?.preloads ?? []);
  const unique = values.filter(({ href }) => {
    if (seen.has(href)) return false;
    seen.add(href);
    return true;
  });

  return {
    markup: unique
      .map(
        ({ href, type }) =>
          `<link rel="preload" href="${escapeDocumentText(href)}" as="font" type="${escapeDocumentText(type)}" crossorigin>`,
      )
      .join("\n  "),
    header: unique
      .map(({ href, type }) => `<${href}>; rel=preload; as=font; type=${type}; crossorigin`)
      .join(", "),
  };
}

function resolveDefaultTheme(
  config: DocsConfig & Record<string, any>,
): "light" | "dark" | "system" {
  const toggle = config.themeToggle;
  const value = toggle && typeof toggle === "object" ? toggle.default : undefined;
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

function renderThemeBootstrap(config: DocsConfig & Record<string, any>): string {
  const defaultTheme = resolveDefaultTheme(config);
  const toggle = config.themeToggle;
  const allowStoredTheme =
    toggle !== false && !(toggle && typeof toggle === "object" && toggle.enabled === false);

  return `<script>(()=>{try{const fallback=${JSON.stringify(defaultTheme)};const stored=${allowStoredTheme ? 'localStorage.getItem("theme")' : "null"};const selected=stored==="light"||stored==="dark"||stored==="system"?stored:fallback;const resolved=selected==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):selected;const root=document.documentElement;root.classList.remove("light","dark");root.classList.add(resolved);root.style.colorScheme=resolved}catch{}})()</script>`;
}

function pageSocialFrontmatter(
  data: Record<string, unknown>,
): Pick<DocsServerLoadResult, "ogImage" | "openGraph" | "twitter"> {
  const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  return {
    ...(typeof data.ogImage === "string" ? { ogImage: data.ogImage } : {}),
    ...(isObject(data.openGraph)
      ? { openGraph: data.openGraph as PageFrontmatter["openGraph"] }
      : {}),
    ...(isObject(data.twitter) ? { twitter: data.twitter as PageFrontmatter["twitter"] } : {}),
  };
}

/**
 * The page's social card fields. Without a static `openGraph` or `ogImage`, a
 * configured `og.endpoint` gets the page title and description, as the Next.js
 * adapter's remark-og plugin does.
 */
function resolvePageSocialCard(
  config: DocsConfig & Record<string, any>,
  data: FarmDocsPageData,
): Pick<PageFrontmatter, "title" | "description" | "ogImage" | "openGraph" | "twitter"> {
  const page = {
    title: data.title,
    description: data.description,
    ogImage: data.ogImage,
    openGraph: data.openGraph,
    twitter: data.twitter,
  };
  const endpoint = config.og?.endpoint;
  if (!endpoint || page.openGraph || page.ogImage) return page;
  const params = new URLSearchParams({ title: page.title });
  if (page.description) params.set("description", page.description);
  const url = `${endpoint}?${params.toString()}`;
  return {
    ...page,
    openGraph: { images: [{ url, width: 1200, height: 630 }] },
    twitter: page.twitter ?? { card: "summary_large_image", images: [url] },
  };
}

function renderFarmDocsSocialMeta(
  config: DocsConfig & Record<string, any>,
  data: FarmDocsPageData,
  baseUrl: string | undefined,
): string {
  if (config.og?.enabled === false) return "";
  const absolute = (url: string) =>
    url.startsWith("/") && baseUrl ? `${baseUrl.replace(/\/+$/, "")}${url}` : url;
  const page = resolvePageSocialCard(config, data);
  const openGraph = buildPageOpenGraph(page, config.og, baseUrl);
  const twitter = buildPageTwitter(page, config.og, baseUrl);
  const tags: Array<[attribute: "property" | "name", key: string, value: string | undefined]> = [];
  if (openGraph) {
    tags.push(["property", "og:title", openGraph.title]);
    tags.push(["property", "og:description", openGraph.description]);
    for (const image of openGraph.images ?? []) {
      tags.push(["property", "og:image", absolute(image.url)]);
      tags.push(["property", "og:image:width", image.width?.toString()]);
      tags.push(["property", "og:image:height", image.height?.toString()]);
    }
  }
  if (twitter) {
    tags.push(["name", "twitter:card", twitter.card ?? config.metadata?.twitterCard]);
    tags.push(["name", "twitter:title", twitter.title]);
    tags.push(["name", "twitter:description", twitter.description]);
    for (const image of twitter.images ?? []) tags.push(["name", "twitter:image", absolute(image)]);
  }
  return tags
    .filter((tag): tag is [(typeof tag)[0], string, string] => Boolean(tag[2]))
    .map(
      ([attribute, key, value]) =>
        `<meta ${attribute}="${key}" content="${escapeDocumentText(value)}">`,
    )
    .join("\n  ");
}

function renderFarmDocsDocument(input: {
  config: DocsConfig & Record<string, any>;
  data: FarmDocsPageData;
  markup: string;
  /** The app renderer's hydration script, which runs before the client entry hydrates. */
  hydrationScript?: string;
  /**
   * Solid's render id for the page. Farm's Solid renderer hydrates a container from the id its
   * `data-farm-solid-render-id` names, and guesses one from the first hydration key without it.
   * The page renders from Solid's root context, whose id is empty, and the guess misreads a root
   * key such as `a600` as render id `a6`.
   */
  solidRenderId?: string;
  clientEntry: string;
  stylesheets: readonly string[];
  modulePreloads?: readonly string[];
  fonts?: FarmDocsRuntimeFonts;
  /** Request origin, so the Markdown alternate link is absolute as in the Next.js layout. */
  origin?: string;
}): string {
  const { config, data } = input;
  const markdownHref = `${input.origin ?? ""}${data.url.replace(/\/+$/, "")}.md`;
  const { clientConfig, configModule, configFromModule } = splitClientDocsConfig(config);
  const description = data.description ?? config.metadata?.description;
  const themeName = config.theme?.name ?? "default";
  const favicon = typeof config.favicon === "string" ? config.favicon : undefined;
  const rootClasses = runtimeFontClasses(input.fonts);
  const rootStyle = runtimeFontStyle(input.fonts);
  const fontPreloads = runtimeFontPreloads(input.fonts).markup;
  const defaultTheme = resolveDefaultTheme(config);
  const fallbackTheme = defaultTheme === "dark" ? "dark" : "light";

  return `<!doctype html>
<html class="${fallbackTheme}" lang="${escapeDocumentText(data.locale ?? "en")}" data-docs-theme="${escapeDocumentText(themeName)}" data-farm-docs-runtime="true">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="generator" content="@farming-labs/farmjs">
  <title>${escapeDocumentText(data.documentTitle)}</title>
  ${description ? `<meta name="description" content="${escapeDocumentText(description)}">` : ""}
  ${renderFarmDocsSocialMeta(config, data, resolveDocsMetadataBaseUrl(config as any) ?? input.origin)}
  <link rel="alternate" type="text/markdown" href="${escapeDocumentText(markdownHref)}">
  ${favicon ? `<link rel="icon" href="${escapeDocumentText(favicon)}">` : ""}
  ${renderThemeBootstrap(config)}
  ${fontPreloads}
  <link rel="stylesheet" href="${getFarmDocsBrowserCssHref()}">
  ${input.hydrationScript ?? ""}
  ${input.stylesheets
    .map((href) => `<link rel="stylesheet" href="${escapeDocumentText(href)}">`)
    .join("\n  ")}
  ${[...new Set(input.modulePreloads ?? [])]
    .map((href) => `<link rel="modulepreload" href="${escapeDocumentText(href)}">`)
    .join("\n  ")}
</head>
<body>
  <div id="root"><div id="farm-docs-root"${input.solidRenderId === undefined ? "" : ` data-farm-solid-render-id="${escapeDocumentText(input.solidRenderId)}"`}${rootClasses ? ` class="${escapeDocumentText(rootClasses)}"` : ""}${rootStyle ? ` style="${escapeDocumentText(rootStyle)}"` : ""}>${input.markup}</div></div>
  <script>window.__FARM_DOCS_ADAPTER__=${serializeInlineJson({
    config: clientConfig,
    data,
    ...(configModule ? { configModule: true } : {}),
    ...(configFromModule.length > 0 ? { configFromModule } : {}),
  })};</script>
  <script type="module" src="${escapeDocumentText(input.clientEntry)}"></script>
</body>
</html>`;
}

/**
 * The page paths this runtime renders as HTML, read from the content directory, so a
 * host can prerender them at build time. With i18n, pages render in the default locale.
 */
export function listFarmDocsPages(
  config: DocsConfig & Record<string, any>,
  options: { rootDir?: string } = {},
): string[] {
  const entry = config.entry ?? "docs";
  const rootDir = path.resolve(options.rootDir ?? config.rootDir ?? process.cwd());
  const contentDirBase = String(config.contentDir ?? entry);
  const defaultLocale = resolveDocsI18n(config.i18n)?.defaultLocale;
  const contentDir = path.resolve(
    rootDir,
    defaultLocale ? path.join(contentDirBase, defaultLocale) : contentDirBase,
  );
  const docsPath = farmDocsPath(config);
  // Agent-only pages have no HTML page to prerender.
  return listDocsContentFiles(contentDir, entry)
    .filter((file) => !resolveDocsPageAudience(matter(fs.readFileSync(file.path)).data.audience))
    .map((page) => farmDocsPageUrl(docsPath.slice(1), page.slug));
}

/**
 * Every path this runtime answers: exact `paths`, and `prefixes` answered with every path below
 * them. A host that serves a static 404 page to the rest (Farm's `experimental.staticNotFound`
 * on Vercel) keeps sending these to the server.
 */
export function listFarmDocsRoutes(config: DocsConfig & Record<string, any>): {
  paths: string[];
  prefixes: string[];
} {
  const routes = resolveFarmDocsRuntimeRoutes(config, resolveDocsMcpConfig(config.mcp).route);
  return {
    paths: [
      ...FARM_DOCS_PUBLIC_PATHS,
      FARM_DOCS_BROWSER_CSS_PATH,
      ...(getFarmDocsIconSprite(config.icons) ? [getFarmDocsIconSprite(config.icons)!.path] : []),
    ],
    prefixes: [
      routes.docsPath,
      routes.apiPath,
      ...(routes.apiReferencePath ? [routes.apiReferencePath] : []),
      ...routes.mcpRoutes,
      ...FARM_DOCS_DISCOVERY_PREFIXES,
    ],
  };
}

/**
 * Create the complete Farm docs runtime owned by this adapter.
 *
 * Farm core supplies host assets and module loading; this adapter owns route
 * classification, docs APIs, content loading, React rendering, and hydration
 * state for every documentation request. With `config.roots`, it serves each extra docs set
 * too, as {@link createFarmDocsMultiRuntimeHandler} does.
 */
export function createFarmDocsRuntimeHandler(
  config: DocsConfig & Record<string, any>,
  options: FarmDocsRuntimeHandlerOptions = {},
): (request: Request) => Promise<Response | null> {
  if (config.roots?.length) {
    return createFarmDocsMultiRuntimeHandler(resolveDocsRoots(config), options);
  }
  return createFarmDocsSingleRuntimeHandler(config, options);
}

function createFarmDocsSingleRuntimeHandler(
  config: DocsConfig & Record<string, any>,
  options: FarmDocsRuntimeHandlerOptions,
  iconSets: unknown[] = [],
) {
  // Farm core shallow-merges farm.config's inline docs options over docs.config, so a theme set
  // or a page option replaced inline only meets the theme's defaults here.
  const runtimeConfig = {
    ...applyThemeConfigDefaults(config),
    rootDir: options.rootDir ?? config.rootDir ?? process.cwd(),
    _immutableContent: options.immutableContent === true,
    _isPathGuarded: options.isPathGuarded,
  };
  iconSets.push(runtimeConfig.icons);
  const docsServer = createDocsServer(runtimeConfig);
  const mcpServer = docsServer.mcpServer;
  if (mcpServer && options.registerMCPServer && mcpServer.route.startsWith("/")) {
    try {
      // The host owns the registration's lifetime (dev drops it on restart).
      options.registerMCPServer({
        name: mcpServer.name,
        version: mcpServer.version,
        ...(mcpServer.description ? { description: mcpServer.description } : {}),
        path: mcpServer.route as `/${string}`,
      });
    } catch (error) {
      // The catalog is discovery only; a rejected entry must not take the docs down.
      console.warn("[farmjs] could not list the docs MCP server in the AI catalog:", error);
    }
  }
  // With immutable content a page renders the same way every time, so a
  // production server renders it once and reuses the result. Only the request
  // origin in the Markdown alternate link differs between requests; the page is
  // rendered with a token in its place, and each response puts the origin back.
  const cachedResponse = runtimeConfig._immutableContent
    ? createFarmDocsResponseCache(FARM_DOCS_RESPONSE_CACHE_MAX_SIZE)
    : null;
  const originToken = `farm-docs-origin-${randomUUID()}`;
  // Farm prerenders pages through Nitro, which marks each build-time request with
  // x-nitro-prerender. That file is served on every origin, so its links take the
  // configured base URL, or stay relative.
  const prerenderOrigin = (resolveDocsMetadataBaseUrl(runtimeConfig as any) ?? "").replace(
    /\/+$/,
    "",
  );

  function isNotFoundError(error: unknown): boolean {
    return (
      Boolean(error) && typeof error === "object" && (error as { status?: unknown }).status === 404
    );
  }

  const pageI18n = resolveDocsI18n(runtimeConfig.i18n);
  async function renderPage(pathname: string, locale?: string) {
    let data: FarmDocsPageData;
    try {
      data = toFarmDocsPageData(await docsServer.load({ pathname, locale }));
    } catch (error) {
      // Unknown paths are never cached, so arbitrary URLs cannot fill the cache.
      if (isNotFoundError(error)) {
        // An agent-only page must not fall through to the host's own route for its source file.
        return (error as { audience?: unknown }).audience === "agent"
          ? ({ agentOnly: true } as const)
          : null;
      }
      throw error;
    }
    const loadUIModule = options.loadUIModule ?? options.loadReactModule;
    const ui = loadUIModule
      ? await loadUIModule()
      : ((await import("./react.js")) as FarmDocsServerUIModule);
    await ui.loadFarmDocsPageModule?.(data);
    const { markup, hydrationScript, solidRenderId } = await renderFarmDocsUI(
      ui,
      { config: runtimeConfig, data },
      options.loadRenderer,
    );
    const fonts = await options.resolveLayoutFonts?.(pathname);
    const html = renderFarmDocsDocument({
      config: runtimeConfig,
      data,
      markup,
      hydrationScript,
      solidRenderId,
      clientEntry: options.clientEntry ?? "/farm-client.js",
      stylesheets: options.stylesheets ?? [],
      modulePreloads: options.modulePreloads && [
        ...options.modulePreloads.runtime,
        // Matched the way the browser finds the page's module: the server's source path can be
        // relative to the content directory, where the client build's keeps the app's prefix.
        ...(resolveDocsModule(options.modulePreloads.pages, data.sourcePath, data.entry) ?? []),
      ],
      fonts,
      origin: originToken,
    });
    return {
      htmlParts: html.split(originToken),
      fontPreloadHeader: runtimeFontPreloads(fonts).header,
    };
  }

  async function renderNavigationBody(pathname: string, locale?: string) {
    return JSON.stringify({
      data: toFarmDocsPageData(await docsServer.load({ pathname, locale })),
    });
  }

  async function respondWithNavigationData(
    pathname: string,
    locale: string | undefined,
    method: string,
    headers: Record<string, string>,
  ): Promise<Response> {
    try {
      const body = cachedResponse
        ? await cachedResponse(
            `navigation\0${locale ?? ""}\0${pathname}`,
            () => renderNavigationBody(pathname, locale),
            (value) => value.length,
          )
        : await renderNavigationBody(pathname, locale);
      return new Response(method.toUpperCase() === "HEAD" ? null : body, {
        headers: { "Content-Type": "application/json", ...headers },
      });
    } catch (error) {
      const status =
        error &&
        typeof error === "object" &&
        typeof (error as { status?: unknown }).status === "number"
          ? (error as { status: number }).status
          : 500;
      if (status === 404) {
        return Response.json({ error: "Documentation page not found." }, { status });
      }
      throw error;
    }
  }

  return async function handleFarmDocsRuntimeRequest(request: Request): Promise<Response | null> {
    const url = new URL(request.url);
    if (url.pathname.startsWith(FARM_DOCS_ICON_SPRITE_PREFIX)) {
      // Sprite URLs live outside the docs roots. Resolve them lazily from all themed configs.
      const sprite = iconSets
        .map(getFarmDocsIconSprite)
        .find((item) => item?.path === url.pathname);
      if (sprite) {
        return new Response(request.method.toUpperCase() === "HEAD" ? null : sprite.svg, {
          status: 200,
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            // The path changes with the content.
            "Cache-Control": "public, max-age=31536000, immutable",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
    }

    if (url.pathname === FARM_DOCS_BROWSER_CSS_PATH) {
      return new Response(
        request.method.toUpperCase() === "HEAD" ? null : loadFarmDocsBrowserCss(),
        {
          status: 200,
          headers: {
            "Content-Type": "text/css; charset=utf-8",
            "Cache-Control": "public, max-age=31536000, immutable",
          },
        },
      );
    }

    const locale = resolveDocsLocale(url.searchParams, pageI18n) ?? pageI18n?.defaultLocale;
    const dataPagePath = getFarmDocsPagePathFromDataPath(url.pathname);
    if (dataPagePath !== null) {
      const pageUrl = new URL(url);
      pageUrl.pathname = dataPagePath;
      if (isDocsPageRequest(runtimeConfig, new Request(pageUrl, { method: request.method }))) {
        // A guarded page's data answers only where its guard also ran, as its `.md` does.
        if (options.isPathGuarded?.(dataPagePath) && !options.isPathGuarded(url.pathname)) {
          return Response.json({ error: "Documentation page not found." }, { status: 404 });
        }
        return respondWithNavigationData(dataPagePath, locale, request.method, {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        });
      }
    }

    if (
      request.method.toUpperCase() === "GET" &&
      request.headers.get(FARM_DOCS_NAVIGATION_HEADER) === "1" &&
      isDocsPageRequest(runtimeConfig, request)
    ) {
      return respondWithNavigationData(url.pathname, locale, "GET", {
        "Cache-Control": "no-store",
        Vary: FARM_DOCS_NAVIGATION_HEADER,
      });
    }

    if (!isHtmlDocsPageRequest(runtimeConfig, request)) {
      return docsServer.handle(request);
    }

    const page = cachedResponse
      ? await cachedResponse(
          `page\0${locale ?? ""}\0${url.pathname}`,
          () => renderPage(url.pathname, locale),
          (value) =>
            value?.htmlParts
              ? value.htmlParts.reduce((size, part) => size + part.length, 0) +
                (value.fontPreloadHeader?.length ?? 0)
              : 0,
        )
      : await renderPage(url.pathname, locale);
    if (!page) return null;
    if (page.agentOnly) {
      // Agent-only pages have no HTML page; agents read them at `{page}.md`.
      return new Response(request.method.toUpperCase() === "HEAD" ? null : "Not Found", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
          "X-Farm-Docs-Adapter": "@farming-labs/farmjs",
        },
      });
    }

    const fontPreloadHeader = page.fontPreloadHeader;
    const origin = request.headers.has("x-nitro-prerender") ? prerenderOrigin : url.origin;
    const html = page.htmlParts.join(escapeDocumentText(origin));

    const init: ResponseInit = {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        "X-Farm-Docs-Adapter": "@farming-labs/farmjs",
        ...(fontPreloadHeader ? { Link: fontPreloadHeader } : {}),
      },
    };
    if (request.method.toUpperCase() === "HEAD") return new Response(null, init);
    return options.createHtmlResponse
      ? options.createHtmlResponse(html, init)
      : new Response(html, init);
  };
}

/**
 * Serve several docs roots, each with its own config, from one Farm app.
 *
 * A root answers the pages, Markdown mirrors and navigation data under its `entry`. The docs
 * API answers for the root named by `?root=`, then `?pathname=`, then the page that asked (its
 * `Referer`), so each root's search stays its own. Site-wide files, MCP and the API reference
 * come from the first root.
 */
export function createFarmDocsMultiRuntimeHandler(
  configs: ReadonlyArray<DocsConfig & Record<string, any>>,
  options: FarmDocsRuntimeHandlerOptions = {},
): (request: Request) => Promise<Response | null> {
  const apiRoute = configs[0]?.cloud?.apiRoute;
  const iconSets: unknown[] = [];
  return createDocsRootHandler(
    configs.map(({ roots: _roots, ...config }, index) => ({
      entry: farmDocsPath(config),
      handle: createFarmDocsSingleRuntimeHandler(
        config,
        {
          ...options,
          // The first root owns MCP, so it alone is listed in the AI catalog.
          registerMCPServer: index === 0 ? options.registerMCPServer : undefined,
        },
        iconSets,
      ),
    })),
    { apiRoute: typeof apiRoute === "string" && apiRoute.trim() ? apiRoute : undefined },
  );
}
