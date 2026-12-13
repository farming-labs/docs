/**
 * Resolves the `mcp` block of docs.config. It lives apart from the MCP server (mcp.ts) so a docs
 * runtime can read its MCP settings, and reject invalid ones at startup, without loading the MCP
 * SDK and the tool schemas.
 */
import {
  isDocsMcpOAuthScopeToken,
  normalizeDocsMcpAuthorizationServerUrls,
  normalizeDocsMcpEndpointPath,
} from "./mcp-auth.js";
import type {
  DocsMcpResolvedConfig,
  DocsMcpResolvedCorsConfig,
  DocsMcpResolvedPromptsConfig,
  DocsMcpResolvedProtectedResourceConfig,
  DocsMcpResolvedSecurityConfig,
} from "./mcp.js";
import type { DocsMcpConfig, DocsMcpCorsConfig, DocsMcpProtectedResourceConfig } from "./types.js";

export const DEFAULT_MCP_VERSION = "0.0.0";
export const DEFAULT_MCP_NAME = "@farming-labs/docs";
export const DEFAULT_DOCS_MCP_MAX_BODY_BYTES = 1024 * 1024;
export const DEFAULT_DOCS_MCP_MAX_TOOL_INPUT_ELEMENTS = 10_000;
export const DEFAULT_DOCS_MCP_CORS_MAX_AGE_SECONDS = 600;
export const DEFAULT_DOCS_MCP_CORS_ALLOWED_HEADERS: readonly string[] = Object.freeze([
  "Accept",
  "Authorization",
  "Content-Type",
  "Last-Event-ID",
  "MCP-Method",
  "MCP-Name",
  "MCP-Protocol-Version",
  "MCP-Session-Id",
]);
export const DEFAULT_DOCS_MCP_CORS_EXPOSED_HEADERS: readonly string[] = Object.freeze([
  "MCP-Protocol-Version",
  "MCP-Session-Id",
  "WWW-Authenticate",
]);

export function normalizeDocsMcpRoute(route?: string): string {
  return normalizeDocsMcpEndpointPath(route);
}

export function resolveDocsMcpConfig(
  mcp?: boolean | DocsMcpConfig,
  defaults: {
    defaultName?: string;
    defaultVersion?: string;
    defaultRoute?: string;
  } = {},
): DocsMcpResolvedConfig {
  if (mcp === false) {
    return {
      enabled: false,
      route: normalizeDocsMcpRoute(defaults.defaultRoute),
      name: defaults.defaultName ?? DEFAULT_MCP_NAME,
      version: defaults.defaultVersion ?? DEFAULT_MCP_VERSION,
      tools: {
        listDocs: true,
        listPages: true,
        listPageSections: true,
        readPage: true,
        readPages: true,
        submitFeedback: true,
        listTasks: true,
        readTask: true,
        searchDocs: true,
        searchFacets: true,
        listContentChanges: true,
        hydrateContentChanges: true,
        getNavigation: true,
        getCodeExamples: true,
        getConfigSchema: true,
        getContext: true,
        getTrustMetadata: true,
      },
      prompts: resolveDocsMcpPromptsConfig(),
      security: resolveDocsMcpSecurityConfig(),
    };
  }

  const config = mcp && typeof mcp === "object" ? mcp : {};

  return {
    enabled: typeof mcp === "boolean" ? mcp : (config.enabled ?? true),
    route: normalizeDocsMcpRoute(config.route ?? defaults.defaultRoute),
    name: config.name ?? defaults.defaultName ?? DEFAULT_MCP_NAME,
    version: config.version ?? defaults.defaultVersion ?? DEFAULT_MCP_VERSION,
    tools: {
      listDocs: config.tools?.listDocs ?? true,
      listPages: config.tools?.listPages ?? true,
      listPageSections: config.tools?.listPageSections ?? true,
      readPage: config.tools?.readPage ?? true,
      readPages: config.tools?.readPages ?? true,
      submitFeedback: config.tools?.submitFeedback ?? true,
      listTasks: config.tools?.listTasks ?? true,
      readTask: config.tools?.readTask ?? true,
      searchDocs: config.tools?.searchDocs ?? true,
      searchFacets: config.tools?.searchFacets ?? true,
      listContentChanges: config.tools?.listContentChanges ?? true,
      hydrateContentChanges: config.tools?.hydrateContentChanges ?? true,
      getNavigation: config.tools?.getNavigation ?? true,
      getCodeExamples: config.tools?.getCodeExamples ?? true,
      getConfigSchema: config.tools?.getConfigSchema ?? true,
      getContext: config.tools?.getContext ?? true,
      getTrustMetadata: config.tools?.getTrustMetadata ?? true,
    },
    prompts: resolveDocsMcpPromptsConfig(config.prompts),
    security: resolveDocsMcpSecurityConfig(config.security),
  };
}

export function resolveDocsMcpPromptsConfig(
  prompts?: DocsMcpConfig["prompts"],
): DocsMcpResolvedPromptsConfig {
  if (prompts === false) {
    return { enabled: false, contracts: false, goldenTasks: [] };
  }

  const config = prompts && typeof prompts === "object" ? prompts : {};
  const configuredContracts = config.contracts;
  const contracts =
    typeof configuredContracts === "boolean" || configuredContracts === undefined
      ? (configuredContracts ?? true)
      : normalizeDocsMcpPromptSelectorList(configuredContracts, "mcp.prompts.contracts");

  return {
    enabled: true,
    contracts,
    goldenTasks: normalizeDocsMcpPromptSelectorList(config.goldenTasks, "mcp.prompts.goldenTasks"),
  };
}

export function normalizeDocsMcpPromptSelectorList(
  value: readonly string[] | undefined,
  configPath: string,
): string[] {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || item.trim().length === 0)
  ) {
    throw new TypeError(`${configPath} must be an array of non-empty strings.`);
  }
  return normalizeMcpStringList(value);
}

export function resolveDocsMcpSecurityConfig(
  security?: DocsMcpConfig["security"],
): DocsMcpResolvedSecurityConfig {
  const configuredMaxBodyBytes = security?.maxBodyBytes;
  const maxBodyBytes =
    typeof configuredMaxBodyBytes === "number" &&
    Number.isFinite(configuredMaxBodyBytes) &&
    configuredMaxBodyBytes > 0
      ? Math.floor(configuredMaxBodyBytes)
      : DEFAULT_DOCS_MCP_MAX_BODY_BYTES;

  const configuredMaxToolInputElements = security?.maxToolInputElements;
  const maxToolInputElements =
    typeof configuredMaxToolInputElements === "number" &&
    Number.isSafeInteger(Math.floor(configuredMaxToolInputElements)) &&
    configuredMaxToolInputElements >= 1
      ? Math.floor(configuredMaxToolInputElements)
      : DEFAULT_DOCS_MCP_MAX_TOOL_INPUT_ELEMENTS;

  return {
    allowedOrigins: security?.allowedOrigins ?? "same-origin",
    authenticate: security?.authenticate,
    protectedResource: resolveDocsMcpProtectedResourceConfig(security?.protectedResource),
    maxBodyBytes,
    maxToolInputElements,
    cors: resolveDocsMcpCorsConfig(security?.cors),
  };
}

export function resolveDocsMcpProtectedResourceConfig(
  config?: DocsMcpProtectedResourceConfig,
): DocsMcpResolvedProtectedResourceConfig | undefined {
  if (!config || typeof config !== "object") return undefined;

  const configuredAuthorizationServers = config.authorizationServers;
  if (
    !Array.isArray(configuredAuthorizationServers) ||
    configuredAuthorizationServers.length === 0 ||
    configuredAuthorizationServers.some(
      (value) => typeof value !== "string" || value.trim().length === 0,
    )
  ) {
    throw new TypeError(
      "mcp.security.protectedResource.authorizationServers must contain at least one authorization server issuer URL.",
    );
  }
  const authorizationServerCandidates = normalizeMcpStringList(configuredAuthorizationServers);
  const authorizationServers = normalizeDocsMcpAuthorizationServerUrls(
    authorizationServerCandidates,
  );
  if (authorizationServers.length !== authorizationServerCandidates.length) {
    throw new TypeError(
      "mcp.security.protectedResource.authorizationServers must use HTTPS issuer URLs without query strings or fragments; HTTP is allowed only for loopback development.",
    );
  }

  const resourceName = normalizeMcpOptionalString(config.resourceName);
  const resourceDocumentation = normalizeMcpOptionalHttpUrl(config.resourceDocumentation);
  if (config.resourceDocumentation !== undefined && !resourceDocumentation) {
    throw new TypeError(
      "mcp.security.protectedResource.resourceDocumentation must be an absolute HTTP or HTTPS URL.",
    );
  }
  return {
    authorizationServers,
    scopesSupported: normalizeMcpScopeList(
      config.scopesSupported,
      "mcp.security.protectedResource.scopesSupported",
    ),
    requiredScopes: normalizeMcpScopeList(
      config.requiredScopes,
      "mcp.security.protectedResource.requiredScopes",
    ),
    ...(resourceName ? { resourceName } : {}),
    ...(resourceDocumentation ? { resourceDocumentation } : {}),
  };
}

export function normalizeMcpStringList(values?: readonly string[]): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(
      values
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  );
}

export function normalizeMcpScopeList(
  values: readonly string[] | undefined,
  path: string,
): string[] {
  if (values === undefined) return [];
  if (
    !Array.isArray(values) ||
    values.some((value) => typeof value !== "string" || !isDocsMcpOAuthScopeToken(value.trim()))
  ) {
    throw new TypeError(`${path} must contain valid OAuth scope tokens.`);
  }
  return normalizeMcpStringList(values);
}

export function normalizeMcpOptionalString(value?: string): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized || undefined;
}

export function normalizeMcpOptionalHttpUrl(value?: string): string | undefined {
  const normalized = normalizeMcpOptionalString(value);
  if (!normalized) return undefined;
  try {
    const url = new URL(normalized);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
      ? normalized
      : undefined;
  } catch {
    return undefined;
  }
}

export function resolveDocsMcpCorsConfig(
  cors?: boolean | DocsMcpCorsConfig,
): DocsMcpResolvedCorsConfig {
  const config = cors && typeof cors === "object" ? cors : {};
  const configuredMaxAge = config.maxAgeSeconds;
  const maxAgeSeconds =
    typeof configuredMaxAge === "number" &&
    Number.isFinite(configuredMaxAge) &&
    configuredMaxAge >= 0
      ? Math.floor(configuredMaxAge)
      : DEFAULT_DOCS_MCP_CORS_MAX_AGE_SECONDS;

  return {
    enabled: cors !== false,
    allowedHeaders: mergeHttpHeaderNames(
      DEFAULT_DOCS_MCP_CORS_ALLOWED_HEADERS,
      config.allowedHeaders,
    ),
    exposedHeaders: mergeHttpHeaderNames(
      DEFAULT_DOCS_MCP_CORS_EXPOSED_HEADERS,
      config.exposedHeaders,
    ),
    allowCredentials: config.allowCredentials === true,
    maxAgeSeconds,
  };
}

export function mergeHttpHeaderNames(
  defaults: readonly string[],
  configured?: readonly string[],
): string[] {
  const headers = new Map<string, string>();
  for (const header of [...defaults, ...(configured ?? [])]) {
    const normalized = header.trim();
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(normalized)) continue;
    const key = normalized.toLowerCase();
    if (!headers.has(key)) headers.set(key, normalized);
  }
  return [...headers.values()];
}
