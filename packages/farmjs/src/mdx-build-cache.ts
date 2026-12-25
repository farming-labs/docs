import { DocsBuildCache, docsBuildCacheDigest } from "@farming-labs/docs/build";
import type mdx from "@mdx-js/rollup";

type CompiledMdx = Awaited<ReturnType<ReturnType<typeof mdx>["transform"]>>;

export const mdxCacheDigest = docsBuildCacheDigest;

/**
 * Compiled pages carry their highlighted code as inline-styled JSX, about 200 KB per page on
 * farmjs.dev. The shared 32 MiB default kept 152 of its 256 pages, so the other pages compiled
 * and highlighted again on every build.
 */
const MDX_BUILD_CACHE_MAX_BYTES = 256 * 1024 * 1024;

/**
 * The dev server reads its whole cache before the first page compiles, at about 6 ms per MB, so it
 * keeps the pages opened most recently rather than every page: 32 MiB loads in about 200 ms.
 */
export const MDX_DEV_CACHE_MAX_BYTES = 32 * 1024 * 1024;

/** Only the adapter's deterministic MDX stage is cached, never the Vite graph. */
export class MdxBuildCache extends DocsBuildCache<CompiledMdx> {
  constructor(file: string, maxBytes = MDX_BUILD_CACHE_MAX_BYTES, maxEntries?: number) {
    super(file, {
      maxBytes,
      maxEntries,
      validate: (value) =>
        value !== null &&
        typeof value === "object" &&
        "code" in value &&
        typeof value.code === "string",
    });
  }
}

const caches = new Map<string, WeakRef<MdxBuildCache>>();

/**
 * The cache for `file`, shared by the builds of this process that use it. Farm.js builds the client
 * and the server at the same time, and each build reads vite.config.ts into its own docsMdx(): with
 * a cache each, both compiled every page when nothing was cached yet. An entry's key covers its
 * source, options and compiler, so a build can only be given its own output.
 */
export function sharedMdxBuildCache(
  file: string,
  maxBytes = MDX_BUILD_CACHE_MAX_BYTES,
): MdxBuildCache {
  let cache = caches.get(file)?.deref();
  if (!cache) {
    cache = new MdxBuildCache(file, maxBytes);
    caches.set(file, new WeakRef(cache));
  }
  return cache;
}
