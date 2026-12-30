import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DocsConfig } from "@farming-labs/docs";
import {
  normalizePath,
  type ConfigEnv,
  type PluginOption,
  type Plugin,
  type ResolvedConfig,
  type UserConfig,
} from "vite";
import type { createDocsMdxCompiler } from "./mdx-compiler.js";

export interface FarmDocsCodeBlockThemes {
  /** Shiki theme used in light mode. */
  light?: string;
  /** Shiki theme used in dark mode. */
  dark?: string;
}

export interface FarmDocsMdxOptions {
  /**
   * Reuse unchanged MDX compilation across builds and dev server restarts, and between a dev
   * page's client and server modules. Defaults to true; never used in watch builds.
   */
  buildCache?: boolean;
  /** Shiki themes used while compiling Markdown and MDX code blocks. */
  codeBlockThemes?: FarmDocsCodeBlockThemes;
  /** Additional content roots that the development server may compile. */
  contentRoots?: string[];
  /** Path to docs.config, relative to the Farm application root. Its `mdx` plugins compile every page. */
  configPath?: string;
  /** Inline docs config merged after the config file; its `mdx` replaces the file's. */
  config?: Partial<DocsConfig>;
}

const DEFAULT_CODE_BLOCK_THEMES = {
  light: "github-light",
  dark: "github-dark",
} as const;

export function resolveFarmDocsCodeBlockThemes(themes: FarmDocsCodeBlockThemes = {}): {
  light: string;
  dark: string;
} {
  return {
    light: themes.light ?? DEFAULT_CODE_BLOCK_THEMES.light,
    dark: themes.dark ?? DEFAULT_CODE_BLOCK_THEMES.dark,
  };
}

function findWorkspaceRoot(startDir: string): string | null {
  let current = startDir;

  while (true) {
    const workspace = path.join(current, "pnpm-workspace.yaml");
    const docsSrc = path.join(current, "packages", "docs", "src", "index.ts");
    const farmjsSrc = path.join(current, "packages", "farmjs", "src", "index.ts");

    if (fs.existsSync(workspace) && fs.existsSync(docsSrc) && fs.existsSync(farmjsSrc)) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function findRepositoryRoot(startDir: string): string {
  let current = path.resolve(startDir);

  while (true) {
    if (
      fs.existsSync(path.join(current, ".git")) ||
      fs.existsSync(path.join(current, "pnpm-workspace.yaml"))
    ) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) return path.resolve(startDir);
    current = parent;
  }
}

/**
 * Keep external documentation sources importable when the Farm application is
 * nested inside a repository, while retaining explicit escape hatches for
 * content that intentionally lives elsewhere.
 */
export function resolveFarmDocsViteContentRoots(
  appRoot: string = process.cwd(),
  contentRoots: string[] = [],
): string[] {
  const normalizedAppRoot = path.resolve(appRoot);
  return Array.from(
    new Set(
      [
        normalizedAppRoot,
        findRepositoryRoot(normalizedAppRoot),
        ...contentRoots.map((root) => path.resolve(normalizedAppRoot, root)),
      ].map(normalizePath),
    ),
  );
}

/**
 * Point the docs packages at their TypeScript sources, for working on the adapter
 * against an app in this repository. Opt-in: apps in the repository (the docs
 * website) run the built packages like any other consumer.
 */
function resolveWorkspaceAliases() {
  if (process.env.FARMING_LABS_DOCS_SOURCE !== "1") return [];
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const workspaceRoot = findWorkspaceRoot(moduleDir);

  if (!workspaceRoot) return [];

  const docsSrc = normalizePath(path.join(workspaceRoot, "packages", "docs", "src"));
  const farmjsSrc = normalizePath(path.join(workspaceRoot, "packages", "farmjs", "src"));
  const themeSrc = normalizePath(path.join(workspaceRoot, "packages", "fumadocs", "src"));

  return [
    {
      find: /^@farming-labs\/docs$/,
      replacement: `${docsSrc}/index.ts`,
    },
    {
      find: /^@farming-labs\/docs\/(.+)$/,
      replacement: `${docsSrc}/$1`,
    },
    {
      find: /^@farming-labs\/farmjs$/,
      replacement: `${farmjsSrc}/index.ts`,
    },
    {
      find: /^@farming-labs\/farmjs\/(.+)$/,
      replacement: `${farmjsSrc}/$1`,
    },
    {
      find: /^@farming-labs\/theme$/,
      replacement: `${themeSrc}/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/mdx$/,
      replacement: `${themeSrc}/mdx.ts`,
    },
    {
      find: /^@farming-labs\/theme\/default$/,
      replacement: `${themeSrc}/default/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/darksharp$/,
      replacement: `${themeSrc}/darksharp/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/pixel-border$/,
      replacement: `${themeSrc}/pixel-border/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/colorful$/,
      replacement: `${themeSrc}/colorful/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/shiny$/,
      replacement: `${themeSrc}/shiny/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/darkbold$/,
      replacement: `${themeSrc}/darkbold/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/greentree$/,
      replacement: `${themeSrc}/greentree/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/concrete$/,
      replacement: `${themeSrc}/concrete/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/hardline$/,
      replacement: `${themeSrc}/hardline/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/shadcn$/,
      replacement: `${themeSrc}/shadcn/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/threadline$/,
      replacement: `${themeSrc}/threadline/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/command-grid$/,
      replacement: `${themeSrc}/command-grid/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/ledger$/,
      replacement: `${themeSrc}/ledger/index.ts`,
    },
    {
      find: /^@farming-labs\/theme\/search$/,
      replacement: `${themeSrc}/search.ts`,
    },
    {
      find: /^@farming-labs\/theme\/api$/,
      replacement: `${themeSrc}/docs-api.ts`,
    },
    {
      find: /^@farming-labs\/theme\/tanstack$/,
      replacement: `${themeSrc}/tanstack.ts`,
    },
    {
      find: /^@farming-labs\/theme\/ai$/,
      replacement: `${themeSrc}/ai-search-dialog.tsx`,
    },
  ];
}

function packageRoot(file: string): string {
  let current = path.dirname(file);
  while (!fs.existsSync(path.join(current, "package.json"))) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return `${normalizePath(current)}/`;
}

const SERVER_REACT_ID = "\0farming-labs-farmjs-server-react:";

/**
 * Keeps the docs pages' server render on React during development when the app's Vite config
 * points `react` at another library, as `@preact/preset-vite` does with `preact/compat`.
 *
 * The pages, this package, and the theme render with React, and the theme's MDX components
 * come from packages Node loads with React. An alias reaches only the modules Vite transforms,
 * so it would split one render between two libraries, and Preact's string renderer drops React
 * elements without an error. Farm's production server keeps `react` external for apps on
 * other renderers, so it loads React there already; this gives development the same modules.
 */
function docsServerReact(): Plugin {
  const requireReact = createRequire(import.meta.url);
  const roots = [packageRoot(fileURLToPath(import.meta.url))];
  try {
    roots.push(packageRoot(requireReact.resolve("@farming-labs/theme/mdx")));
  } catch {
    // Installed copies of the theme match the node_modules pattern below.
  }
  const isDocsModule = (id: string) => {
    const file = normalizePath(id.split("?", 1)[0]);
    return (
      /\.mdx?$/.test(file) ||
      /\/node_modules\/@farming-labs\/(?:farmjs|theme)\//.test(file) ||
      roots.some((root) => file.startsWith(root))
    );
  };
  let aliased = false;
  return {
    name: "farming-labs-farmjs-server-react",
    apply: "serve",
    configResolved(config) {
      aliased = config.resolve.alias.some(({ find }) =>
        typeof find === "string"
          ? find === "react" || find === "react-dom"
          : find.test("react") || find.test("react-dom"),
      );
    },
    resolveId: {
      // Vite's alias plugin has no order, so this runs before it rewrites the specifier.
      order: "pre",
      handler(source, importer, options) {
        if (!aliased || !importer || !/^react(?:-dom)?(?:\/|$)/.test(source)) return null;
        if (this.environment?.config.consumer !== "server" && !options?.ssr) return null;
        return isDocsModule(importer) ? SERVER_REACT_ID + source : null;
      },
    },
    load(id) {
      if (!id.startsWith(SERVER_REACT_ID)) return null;
      const specifier = id.slice(SERVER_REACT_ID.length);
      let names: string[];
      try {
        names = Object.keys(requireReact(specifier)).filter(
          (name) => name !== "default" && /^[A-Za-z_$][\w$]*$/.test(name),
        );
      } catch (error) {
        throw new Error(
          `@farming-labs/farmjs renders docs pages with React on the server and could not load ` +
            `"${specifier}". Install \`react\` and \`react-dom\` in the app.`,
          { cause: error },
        );
      }
      return [
        'import { createRequire } from "node:module";',
        `const mod = createRequire(${JSON.stringify(import.meta.url)})(${JSON.stringify(specifier)});`,
        "export default mod;",
        names.length > 0 ? `export const { ${names.join(", ")} } = mod;` : "",
      ].join("\n");
    },
  };
}

type MdxCompiler = ReturnType<typeof createDocsMdxCompiler>;

/**
 * Compile Markdown and MDX docs pages.
 *
 * The MDX toolchain (unified, remark, rehype, Shiki and the docs build helpers) loads when the
 * first page compiles, or when a production build resolves its config, so the dev server starts
 * without it and pages that are not docs never load it.
 */
/** The module the docs UI imports its page loaders from. */
const FARM_DOCS_PAGE_LOADERS_ID = "virtual:farming-labs-farmjs/page-loaders";
const PAGE_LOADERS_FILTER = /virtual:farming-labs-farmjs\/page-loaders$/;

/**
 * The app's Markdown pages, one lazy loader each, so a page downloads only the Markdown it shows.
 *
 * The glob lives here, in the app's own module graph, rather than in this package's UI. Vite
 * prebundles the UI as a dependency and serves it under a `?v=` hash with a year-long immutable
 * cache, and that hash covers the lockfile and config, not which pages exist: a glob inside the UI
 * stays cached after a page is added, even across dev server restarts, and the new page shows
 * "Page module missing". Kept out of prebundling, this module is served for revalidation, and
 * Vite updates it when a page is added or removed.
 */
function docsPageLoaders(): Plugin {
  const resolvedId = `\0${FARM_DOCS_PAGE_LOADERS_ID}`;
  return {
    name: "farming-labs-farmjs-page-loaders",
    config: () => ({ optimizeDeps: { exclude: [FARM_DOCS_PAGE_LOADERS_ID] } }),
    // The filter keeps the bundler from calling into JavaScript for every module.
    resolveId: {
      filter: { id: PAGE_LOADERS_FILTER },
      handler: (id) => (id === FARM_DOCS_PAGE_LOADERS_ID ? resolvedId : null),
    },
    load: {
      filter: { id: PAGE_LOADERS_FILTER },
      handler: (id) =>
        id === resolvedId ? 'export default import.meta.glob("/**/*.{md,mdx}");\n' : null,
    },
  };
}

export function docsMdx(options: FarmDocsMdxOptions = {}): PluginOption {
  const aliases = resolveWorkspaceAliases();
  const codeBlockThemes = resolveFarmDocsCodeBlockThemes(options.codeBlockThemes);
  let toolchain: Promise<typeof import("./mdx-compiler.js")> | undefined;
  const loadToolchain = () => (toolchain ??= import("./mdx-compiler.js"));

  // `@mdx-js/rollup` reads the mode in its `config` hook, which Vite calls on this plugin
  // before the compiler exists. Replay it when the default compiler is created.
  let mdxConfigHook: [UserConfig, ConfigEnv] | undefined;
  let defaultCompiler: Promise<MdxCompiler> | undefined;
  let loadedDefaultCompiler: MdxCompiler | undefined;
  const replayConfigHook = (compiler: MdxCompiler) => {
    if (mdxConfigHook)
      (compiler.config as (...args: [UserConfig, ConfigEnv]) => void)(...mdxConfigHook);
  };
  const loadDefaultCompiler = () =>
    (defaultCompiler ??= loadToolchain().then(({ createDocsMdxCompiler }) => {
      // The themes as they were when docsMdx() was called, as the cache context records them.
      loadedDefaultCompiler = createDocsMdxCompiler({ ...options, codeBlockThemes });
      replayConfigHook(loadedDefaultCompiler);
      return loadedDefaultCompiler;
    }));
  const appCompilers = new Map<
    string,
    Promise<{ compiler: MdxCompiler; fingerprint: string | undefined } | undefined>
  >();
  const appCompiler = (root: string) => {
    let pending = appCompilers.get(root);
    if (!pending) {
      pending = loadToolchain().then(({ createAppDocsMdxCompiler }) =>
        createAppDocsMdxCompiler(root, options),
      );
      appCompilers.set(root, pending);
    }
    return pending;
  };
  const compilerFor = async (root: string) =>
    (await appCompiler(root))?.compiler ?? (await loadDefaultCompiler());

  let active: Promise<MdxCompiler> | undefined;
  let activeRoot = process.cwd();
  // Vite gives hooks an environment-specific config view, not the same object
  // passed to configResolved. Keep discovery/dev and production scopes separate.
  const buildKey = (config: ResolvedConfig) =>
    JSON.stringify([
      config.root,
      config.cacheDir,
      config.command,
      config.mode,
      Boolean(config.build.watch),
    ]);
  interface CacheScope {
    cache: import("./mdx-build-cache.js").MdxBuildCache;
    fingerprint?: Promise<string | undefined>;
    context: string;
    flushTimer?: ReturnType<typeof setTimeout>;
  }
  const builds = new Map<string, CacheScope>();
  const cacheContext = (config: ResolvedConfig, fingerprint: string | undefined) =>
    JSON.stringify([
      config.root,
      config.mode,
      codeBlockThemes,
      process.versions.node,
      fingerprint ?? null,
    ]);
  // The dev server's cache opens when its first page compiles, so it starts without the toolchain.
  // Its own file holds the pages opened in dev, which compile to different code than a build's.
  const devScopes = new Map<string, Promise<CacheScope | undefined>>();
  const devScope = (config: ResolvedConfig) => {
    const key = buildKey(config);
    let scope = devScopes.get(key);
    if (!scope) {
      scope = (async () => {
        // Hashing the compiler's files needs none of the toolchain: it runs while that loads.
        const fingerprint = import("./mdx-compiler-fingerprint.js").then((module) =>
          module.fingerprintMdxCompiler(),
        );
        fingerprint.catch(() => undefined);
        const app = await appCompiler(config.root);
        if (app && app.fingerprint === undefined) return undefined;
        const { sharedMdxBuildCache, MDX_DEV_CACHE_MAX_BYTES } = await loadToolchain();
        return {
          cache: sharedMdxBuildCache(
            path.join(config.cacheDir, "farming-docs", "mdx-dev-v1.json"),
            MDX_DEV_CACHE_MAX_BYTES,
          ),
          fingerprint,
          context: cacheContext(config, app?.fingerprint),
        };
      })().catch(() => {
        devScopes.delete(key);
        return undefined;
      });
      devScopes.set(key, scope);
    }
    return scope;
  };
  // A dev server has no build end to save at: save shortly after its pages stop compiling.
  const scheduleFlush = (scope: CacheScope) => {
    clearTimeout(scope.flushTimer);
    scope.flushTimer = setTimeout(() => {
      scope.flushTimer = undefined;
      void scope.cache.flush();
    }, 1_000);
    scope.flushTimer.unref?.();
  };
  const cachedCompiler: Plugin = {
    name: "@mdx-js/rollup",
    config(config, env) {
      mdxConfigHook = [config, env];
      if (loadedDefaultCompiler) replayConfigHook(loadedDefaultCompiler);
    },
    async configResolved(config) {
      builds.delete(buildKey(config));
      devScopes.delete(buildKey(config));
      activeRoot = config.root;
      active = undefined;
      // A build compiles pages anyway, and needs the app's plugin fingerprint to key its cache.
      if (config.command !== "build") return;
      const app = await appCompiler(config.root);
      active = compilerFor(config.root);
      await active;
      if (
        options.buildCache !== false &&
        (!app || app.fingerprint !== undefined) &&
        !config.build.watch
      ) {
        const { sharedMdxBuildCache } = await loadToolchain();
        builds.set(buildKey(config), {
          cache: sharedMdxBuildCache(path.join(config.cacheDir, "farming-docs", "mdx-v1.json")),
          context: cacheContext(config, app?.fingerprint),
        });
      }
    },
    transform: {
      // Match the compiler's include rule before crossing the bundler's JS hook
      // boundary. Keep its own filtering below for hosts without hook filters.
      filter: { id: /\.(md|mdx)$/ },
      async handler(code, id) {
        // Outside a build, nothing loads the toolchain until a page compiles. A failure, such as
        // a docs.config that cannot be evaluated, is reported for this page and retried on the
        // next one rather than cached.
        active ??= compilerFor(activeRoot).catch((error: unknown) => {
          active = undefined;
          appCompilers.delete(activeRoot);
          throw error;
        });
        const config = this.environment?.config;
        const page = config && /\.(md|mdx)$/.test(id.split("?", 1)[0]);
        const serving =
          page && config.command === "serve" && !config.build.watch && options.buildCache !== false;
        const scope = serving ? devScope(config) : undefined;
        const compiler = await active;
        const compile = () => compiler.transform.call(this, code, id);
        if (!page) return compile();
        const build = serving ? await scope : builds.get(buildKey(config));
        if (!build) return compile();
        const { fingerprintMdxCompiler, mdxCacheDigest } = await loadToolchain();
        const version = await (build.fingerprint ??= fingerprintMdxCompiler());
        if (!version) return compile();
        const key = mdxCacheDigest(JSON.stringify([build.context, version, id, code]));
        // The page's client and server modules compile to the same code, so one compile serves both.
        const result = await build.cache.compile(id, key, compile);
        if (serving) scheduleFlush(build);
        return result;
      },
    },
    async buildEnd(error) {
      if (!this.environment) return;
      const config = this.environment.config;
      const build =
        config.command === "serve"
          ? await devScopes.get(buildKey(config))
          : builds.get(buildKey(config));
      if (!build || error) return;
      clearTimeout(build.flushTimer);
      build.flushTimer = undefined;
      await build.cache.flush();
    },
  };

  return [
    {
      name: "farming-labs-farmjs-workspace-alias",
      enforce: "pre",
      config(_config, { command }) {
        return {
          ...(aliases.length > 0 ? { resolve: { alias: aliases } } : {}),
          server: {
            fs: {
              allow: resolveFarmDocsViteContentRoots(process.cwd(), options.contentRoots),
            },
          },
          ssr: {
            // The dev server loads `@farming-labs/docs` in Node, like any other package: it has
            // no stylesheets or bundler-only syntax, so running its modules through Vite's SSR
            // transform only slows the first page. Builds still bundle it.
            noExternal:
              command === "serve"
                ? ["@farming-labs/theme"]
                : ["@farming-labs/docs", "@farming-labs/theme"],
          },
        };
      },
    },
    cachedCompiler,
    docsServerReact(),
    docsPageLoaders(),
  ];
}
