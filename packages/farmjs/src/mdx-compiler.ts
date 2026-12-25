import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { DocsMdxOptions, DocsMdxPlugin } from "@farming-labs/docs";
import {
  loadDocsConfigModuleResult,
  resolveDocsConfigPath,
  resolveDocsMdxOptions,
} from "@farming-labs/docs/build";
import type { CompileOptions } from "@mdx-js/mdx";
import mdx from "@mdx-js/rollup";
import {
  applyDocsMarkdownHeadingAnchors,
  encodeDocsHeadingTocUrls,
  isolateDocsMarkdownPromptReferences,
  remarkCodeGroup,
  withDocsMarkdownRenderableHeadings,
} from "./mdx-core.js";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
import { remarkHeading as createFumadocsRemarkHeading } from "fumadocs-core/mdx-plugins/remark-heading";
import { rehypeToc } from "fumadocs-core/mdx-plugins/rehype-toc";
import { rehypeCode } from "fumadocs-core/mdx-plugins/rehype-code";
import { fingerprintMdxPlugins } from "./mdx-plugin-fingerprint.js";
import { resolveFarmDocsCodeBlockThemes, type FarmDocsMdxOptions } from "./vite-plugin.js";
import { remarkDocsTitleSlot } from "./title-slot-mdx.js";

// The MDX toolchain: unified, remark, rehype, Shiki and the docs build helpers. `docsMdx()`
// imports this module when the first page compiles, so loading the Vite plugin, which Farm
// does for every `farm dev`, does not load it.

export { MDX_DEV_CACHE_MAX_BYTES, mdxCacheDigest, sharedMdxBuildCache } from "./mdx-build-cache.js";
export { fingerprintMdxCompiler } from "./mdx-compiler-fingerprint.js";

type MdxPluggable = NonNullable<CompileOptions["remarkPlugins"]>[number];

interface LoadedMdxExtensions {
  remarkPlugins: MdxPluggable[];
  rehypePlugins: MdxPluggable[];
  codeHighlighter?: MdxPluggable;
}

async function loadMdxPlugin(plugin: DocsMdxPlugin, root: string): Promise<MdxPluggable> {
  const module = Array.isArray(plugin) ? plugin[0] : plugin;
  let resolved: string;
  try {
    resolved = createRequire(path.join(root, "package.json")).resolve(module);
  } catch (cause) {
    throw new Error(
      `Could not resolve the MDX plugin ${JSON.stringify(module)} from ${root}. ` +
        "Name an installed package or a path relative to the Farm application root.",
      { cause },
    );
  }
  const { default: attacher } = await import(pathToFileURL(resolved).href);
  if (typeof attacher !== "function") {
    throw new TypeError(
      `The MDX plugin ${JSON.stringify(module)} must default-export a unified plugin function.`,
    );
  }
  return Array.isArray(plugin) && plugin[1] !== undefined ? [attacher, plugin[1]] : attacher;
}

async function loadMdxExtensions(
  options: DocsMdxOptions,
  root: string,
): Promise<LoadedMdxExtensions> {
  const { remarkPlugins, rehypePlugins, codeHighlighter } = resolveDocsMdxOptions(options);
  const load = (plugins: DocsMdxPlugin[]) =>
    Promise.all(plugins.map((plugin) => loadMdxPlugin(plugin, root)));
  const [remark, rehype, [highlighter]] = await Promise.all([
    load(remarkPlugins),
    load(rehypePlugins),
    load(codeHighlighter === undefined ? [] : [codeHighlighter]),
  ]);
  return { remarkPlugins: remark, rehypePlugins: rehype, codeHighlighter: highlighter };
}

/** The app's `mdx`, from the inline config or else from docs.config. */
async function readDocsMdxOptions(
  root: string,
  options: Pick<FarmDocsMdxOptions, "config" | "configPath">,
): Promise<DocsMdxOptions | undefined> {
  if (options.config && Object.hasOwn(options.config, "mdx")) return options.config.mdx;
  let configPath: string;
  try {
    configPath = resolveDocsConfigPath(root, options.configPath);
  } catch (error) {
    if (options.configPath) throw error;
    return undefined;
  }
  const result = await loadDocsConfigModuleResult(root, configPath, { silent: true });
  if (result.status === "evaluated") return result.config.mdx;
  if (/\bmdx\s*:/.test(fs.readFileSync(result.path, "utf8"))) {
    throw new Error(
      `Could not evaluate ${result.path} to read its \`mdx\` plugins: ${result.error} ` +
        "Fix the error so the config can be imported at build time.",
    );
  }
  return undefined;
}

/** @internal The `@mdx-js/rollup` plugin that compiles docs pages with Farm's transforms. */
export function createDocsMdxCompiler(
  options: FarmDocsMdxOptions,
  app?: LoadedMdxExtensions,
): ReturnType<typeof mdx> {
  return mdx({ include: /\.(md|mdx)$/, ...mdxCompileOptions(options, app) });
}

/**
 * @internal The compiler for the app's own `mdx` plugins, from the inline config or
 * docs.config, with the fingerprint that keys their production cache. Undefined when the app
 * declares none.
 */
export async function createAppDocsMdxCompiler(
  root: string,
  options: FarmDocsMdxOptions,
): Promise<{ compiler: ReturnType<typeof mdx>; fingerprint: string | undefined } | undefined> {
  const value = await readDocsMdxOptions(root, options);
  if (value === undefined) return undefined;
  // Read before loading, so the fingerprint describes the code this process runs.
  const fingerprint =
    options.buildCache === false ? undefined : await fingerprintMdxPlugins(value, root);
  if (options.buildCache === true && fingerprint === undefined) {
    throw new Error(
      "withDocs `buildCache: true` cannot fingerprint the `mdx` plugins in docs.config: " +
        "one of them, or a module it imports, could not be traced. Remove `buildCache` to compile every page.",
    );
  }
  const loaded = await loadMdxExtensions(value, root);
  return { compiler: createDocsMdxCompiler(options, loaded), fingerprint };
}

export function createCanonicalDocsRemarkHeading(): ReturnType<typeof createFumadocsRemarkHeading> {
  return (root, file) => {
    isolateDocsMarkdownPromptReferences(root, file.value);
    applyDocsMarkdownHeadingAnchors(root);
    withDocsMarkdownRenderableHeadings(root, () =>
      createFumadocsRemarkHeading({ customId: false })(root, file, () => undefined),
    );
    encodeDocsHeadingTocUrls(file.data.toc);
    return root;
  };
}

interface MarkdownNode {
  type: string;
  value?: string;
  meta?: string | null;
  children?: MarkdownNode[];
}

// A top-level `audience: agent` frontmatter key, optionally quoted, with an optional comment.
const AGENT_AUDIENCE_LINE = /^audience[ \t]*:[ \t]*(["']?)agent\1[ \t]*(?:#.*)?$/m;

/**
 * Compile an `audience: agent` page without its body. Its HTML route returns 404, so the body must
 * not reach browser chunks; agents read the source through `{page}.md`, which does not use this
 * compiled module. Frontmatter and module exports are kept so metadata keeps resolving.
 */
export function remarkAgentOnlyBody() {
  return (tree: { children: Array<{ type: string; value?: string }> }) => {
    const yaml = tree.children.find((node) => node.type === "yaml");
    if (!yaml?.value || !AGENT_AUDIENCE_LINE.test(yaml.value)) return;
    tree.children = tree.children.filter(
      (node) => node.type === "yaml" || node.type === "mdxjsEsm",
    );
  };
}

/**
 * Preserve Farm's conventional standalone bold code labels without requiring
 * framework-owned HTML. File labels become code-block titles; generic terminal
 * labels are omitted because the language and copy affordance already identify
 * those blocks.
 */
export function remarkStandaloneCodeLabels() {
  return (tree: MarkdownNode) => {
    const children = tree.children;
    if (!children) return tree;

    for (let index = 0; index < children.length - 1; index += 1) {
      const label = children[index];
      const code = children[index + 1];
      const strong = label?.type === "paragraph" ? label.children?.[0] : undefined;
      const text = strong?.type === "strong" ? strong.children?.[0] : undefined;

      if (
        label?.children?.length !== 1 ||
        strong?.children?.length !== 1 ||
        text?.type !== "text" ||
        code?.type !== "code" ||
        !text.value?.trim()
      ) {
        continue;
      }

      const value = text.value.trim();
      if (!/^(terminal|shell|console)$/i.test(value)) {
        const title = `title=${JSON.stringify(value)}`;
        code.meta = [code.meta?.trim(), title].filter(Boolean).join(" ");
      }

      children.splice(index, 1);
      index -= 1;
    }

    return tree;
  };
}

/**
 * Grammars other grammars embed in documentation: frontmatter, and code inside Markdown and
 * HTML. Shiki loads these lazily, so without preloading, whether a block highlights them
 * depends on which pages compiled first. Farm compiles pages separately for the browser and
 * the server, so the two could tokenize one block differently and fail hydration.
 */
export const FARM_DOCS_PRELOADED_CODE_LANGUAGES = [
  "yaml",
  "toml",
  "json",
  "jsonc",
  "html",
  "css",
  "javascript",
  "typescript",
  "jsx",
  "tsx",
  "shellscript",
  "markdown",
  "mdx",
] as const;

/** Shared MDX transforms used by Vite and the build-time edge compiler. */
export function createFarmDocsMdxCompileOptions(
  options: FarmDocsMdxOptions = {},
): Pick<CompileOptions, "remarkPlugins" | "rehypePlugins"> {
  return mdxCompileOptions(options);
}

/** The edge compiler's MDX transforms, with the app's own plugins from docs.config `mdx`. */
export async function loadFarmDocsMdxCompileOptions(
  root: string,
  options: DocsMdxOptions | undefined,
): Promise<Pick<CompileOptions, "remarkPlugins" | "rehypePlugins">> {
  return mdxCompileOptions(
    {},
    options === undefined ? undefined : await loadMdxExtensions(options, root),
  );
}

function mdxCompileOptions(
  options: FarmDocsMdxOptions,
  app?: LoadedMdxExtensions,
): Pick<CompileOptions, "remarkPlugins" | "rehypePlugins"> {
  const codeBlockThemes = resolveFarmDocsCodeBlockThemes(options.codeBlockThemes);
  const remarkPlugins: NonNullable<CompileOptions["remarkPlugins"]> = [
    remarkGfm,
    remarkFrontmatter,
    remarkAgentOnlyBody,
    [remarkMdxFrontmatter, { name: "metadata" }],
    remarkStandaloneCodeLabels,
    remarkCodeGroup,
    createCanonicalDocsRemarkHeading,
    remarkDocsTitleSlot,
    ...(app?.remarkPlugins ?? []),
  ];
  const rehypePlugins: NonNullable<CompileOptions["rehypePlugins"]> = [
    rehypeToc,
    app?.codeHighlighter ?? [
      rehypeCode,
      {
        engine: "oniguruma",
        themes: codeBlockThemes,
        langs: [...FARM_DOCS_PRELOADED_CODE_LANGUAGES],
      },
    ],
    ...(app?.rehypePlugins ?? []),
  ];
  return { remarkPlugins, rehypePlugins };
}
