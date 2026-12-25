import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Read implementation bytes, not mtimes or just package versions: linked workspace
// compilers and patched dependencies can change without a version bump.
const RUNTIME_FILE = /\.(?:[cm]?[jt]sx?|json|wasm)$/;
const MAX_FINGERPRINT_BYTES = 128 * 1024 * 1024;
let pendingFingerprint: Promise<string | undefined> | undefined;
let loadedFingerprint: string | undefined;

export async function packageRoot(name: string, importer: string): Promise<string> {
  const require = createRequire(importer);
  for (const base of require.resolve.paths(name) ?? []) {
    const candidate = path.join(base, name);
    try {
      const manifest = JSON.parse(await fs.readFile(path.join(candidate, "package.json"), "utf8"));
      if (manifest.name === name) return await fs.realpath(candidate);
    } catch {
      /* Try the next Node resolution location. */
    }
  }
  throw new Error(`Cannot fingerprint MDX compiler dependency ${name}`);
}

/** @internal An unavailable fingerprint disables reuse, not compilation. */
export function fingerprintMdxCompiler(): Promise<string | undefined> {
  // Client and SSR graphs can request the same snapshot concurrently. Keep only
  // in-flight work shared; a later build in this process must read inputs again.
  return (pendingFingerprint ??= readCompilerFingerprint()
    .then((current) => {
      loadedFingerprint ??= current;
      // Loaded JS modules don't change when their files are edited in place.
      // Recompile without persistence rather than labeling old code's output
      // with a new on-disk compiler fingerprint in a long-lived build process.
      return current === loadedFingerprint ? current : undefined;
    })
    .finally(() => {
      pendingFingerprint = undefined;
    }));
}

async function readCompilerFingerprint(): Promise<string | undefined> {
  try {
    const implementation = path.dirname(fileURLToPath(import.meta.url));
    const importer = fileURLToPath(import.meta.url);
    const docsRoot = await packageRoot("@farming-labs/docs", importer);
    const directories = new Set([implementation, path.join(docsRoot, "dist")]);
    const queue = await Promise.all([
      ...[
        "@mdx-js/rollup",
        "remark-gfm",
        "remark-frontmatter",
        "remark-mdx-frontmatter",
        "fumadocs-core",
      ].map((name) => packageRoot(name, importer)),
      ...["@mdx-js/mdx", "github-slugger", "parse-entities", "remark-gfm"].map((name) =>
        packageRoot(name, path.join(docsRoot, "package.json")),
      ),
    ]);
    await addPackageTrees(queue, directories);
    return await fingerprintMdxFiles([...directories]);
  } catch {
    return undefined;
  }
}

/**
 * @internal Adds each package root in `queue`, and every package its dependencies reach, to
 * `directories`, so their implementation bytes key the fingerprint.
 */
export async function addPackageTrees(queue: string[], directories: Set<string>): Promise<void> {
  const packages = new Set<string>();
  // Each round reads the packages the last one found, all at once: the tree is the same in any order.
  while (queue.length) {
    const round = queue.splice(0).filter((root) => !packages.has(root) && packages.add(root));
    const found = await Promise.all(
      round.map(async (root) => {
        directories.add(root);
        const importer = path.join(root, "package.json");
        const manifest = JSON.parse(await fs.readFile(importer, "utf8"));
        const required = Object.keys(manifest.dependencies ?? {})
          .filter((name) => !name.startsWith("@types/"))
          .map((name) => packageRoot(name, importer));
        const optional = Object.keys(manifest.optionalDependencies ?? {}).map((name) =>
          packageRoot(name, importer).catch(() => undefined),
        );
        return Promise.all([...required, ...optional]);
      }),
    );
    for (const roots of found) {
      for (const root of roots) if (root) queue.push(root);
    }
  }
}

/** @internal Kept separate to verify changed/deleted compiler dependencies. */
export async function fingerprintMdxFiles(directories: string[]): Promise<string> {
  const files = new Set<string>();
  const seen = new Set<string>();
  // Folders are listed concurrently. The files are hashed in sorted order, so the order
  // they are found in does not change the fingerprint.
  async function visit(directory: string): Promise<void> {
    const real = await fs.realpath(directory);
    if (seen.has(real)) return;
    seen.add(real);
    const folders: Promise<void>[] = [];
    for (const entry of await fs.readdir(real, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const file = path.join(real, entry.name);
      if (entry.isDirectory()) folders.push(visit(file));
      else if (
        entry.isFile() &&
        RUNTIME_FILE.test(entry.name) &&
        !/\.d\.[cm]?ts$|\.(?:test|spec)\.[jt]sx?$/.test(entry.name)
      )
        files.add(file);
      // An untracked symlink inside a compiler package could hide an input.
      else if (entry.isSymbolicLink())
        folders.push(Promise.reject(new Error("Linked compiler input")));
    }
    await Promise.all(folders);
  }
  await Promise.all(directories.map(visit));
  const ordered = [...files].sort();
  const hash = createHash("sha256");
  let bytes = 0;
  // Keep a window of reads ahead of the hash rather than waiting for each batch of 32.
  const reads = new Map<number, Promise<Buffer>>();
  let next = 0;
  for (let index = 0; index < ordered.length; index++) {
    for (; next < ordered.length && next < index + 64; next++) {
      const pending = fs.readFile(ordered[next]);
      // Hashing can stop early, at the size limit or a failed read: leave no read unobserved.
      pending.catch(() => undefined);
      reads.set(next, pending);
    }
    const contents = await reads.get(index)!;
    reads.delete(index);
    bytes += contents.byteLength;
    if (bytes > MAX_FINGERPRINT_BYTES) throw new Error("Compiler fingerprint size limit");
    hash.update(JSON.stringify([ordered[index], contents.byteLength]));
    hash.update(contents);
  }
  return hash.digest("hex");
}
