import path from "node:path";
import type { Plugin, ResolvedConfig } from "vite";

export interface FarmDocsAudienceProjectionsOptions {
  /** Path to docs.config, relative to the Farm application root. */
  configPath?: string;
  /** Farm's `docs.contentDir`, when the app sets one. */
  contentDir?: string;
  /** Farm's `srcDir`. */
  srcDir?: string;
  /** Additional documentation roots, relative to the Farm application root. */
  contentRoots?: readonly string[];
}

function isBundleModuleId(id: string): boolean {
  const cleanId = id.split("?", 1)[0]!.replaceAll("\\", "/");
  return /(?:^|\/)audience-projections-bundle\.(?:[cm]?js|ts)$/.test(cleanId);
}

/**
 * The content directories Farm bundles into a production server: `docs.contentDir`, else
 * `<srcDir>/app/<entry>`, else `<entry>`, plus any extra roots. A directory that is not the
 * one the server reads only adds pages it never looks up.
 */
async function resolveContentDirs(
  root: string,
  options: FarmDocsAudienceProjectionsOptions,
): Promise<string[]> {
  let config: { contentDir?: unknown; entry?: unknown } | undefined;
  try {
    const { loadDocsConfigModule } = await import("@farming-labs/docs/build");
    config = (await loadDocsConfigModule(root, options.configPath, { silent: true }))?.config;
  } catch {
    config = undefined;
  }
  const entry =
    (typeof config?.entry === "string" ? config.entry.replace(/^\/+|\/+$/g, "") : "") || "docs";
  const configured = options.contentDir ?? config?.contentDir;
  const candidates =
    typeof configured === "string" && configured.trim()
      ? [configured]
      : [path.join(options.srcDir || "src", "app", entry), entry];
  return [...candidates, ...(options.contentRoots ?? [])].map((dir) => path.resolve(root, dir));
}

/**
 * Snapshot the pages' audience projections into production builds, so a new server instance
 * reads them instead of parsing every page's MDX before its first search, MCP or Markdown
 * response. Development projects at request time, so edits show up without a rebuild.
 */
export function docsAudienceProjectionsBundle(
  options: FarmDocsAudienceProjectionsOptions = {},
): Plugin {
  let root = process.cwd();
  let source: Promise<string> | undefined;

  return {
    name: "farming-labs-farmjs-audience-projections",
    enforce: "pre",
    apply: "build",
    configResolved(config: ResolvedConfig) {
      root = config.root;
    },
    load: {
      // Keeps the bundler from calling into JavaScript for every module of a build.
      filter: { id: /audience-projections-bundle\.(?:[cm]?js|ts)(?:\?|$)/ },
      async handler(id, loadOptions) {
        if (!isBundleModuleId(id)) return undefined;
        // Only the server reads page files. A browser bundle keeps the empty fallback.
        if (loadOptions?.ssr === false) return undefined;
        // Only a build renders the snapshot, so `withDocs()` does not load the docs engine.
        source ??= Promise.all([
          resolveContentDirs(root, options),
          import("./audience-projections-render.js"),
        ]).then(([dirs, { renderDocsAudienceProjectionsBundle }]) =>
          renderDocsAudienceProjectionsBundle(dirs),
        );
        return source;
      },
    },
  };
}
