import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Read implementation bytes, not mtimes or just package versions: linked workspace
// compilers and patched dependencies can change without a version bump. Read them synchronously:
// there are thousands of small files, and a build keeps the event loop too busy to wait for each.
const RUNTIME_FILE = /\.(?:[cm]?[jt]sx?|json|wasm)$/;
const MAX_FINGERPRINT_BYTES = 128 * 1024 * 1024;
let pendingFingerprint: Promise<string | undefined> | undefined;
let loadedFingerprint: string | undefined;

export function packageRoot(name: string, importer: string): string {
  const require = createRequire(importer);
  for (const base of require.resolve.paths(name) ?? []) {
    const candidate = path.join(base, name);
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(candidate, "package.json"), "utf8"));
      if (manifest.name === name) return fs.realpathSync(candidate);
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
    const docsRoot = packageRoot("@farming-labs/docs", importer);
    const directories = new Set([implementation, path.join(docsRoot, "dist")]);
    const queue = [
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
    ];
    addPackageTrees(queue, directories);
    return await fingerprintMdxFiles([...directories]);
  } catch {
    return undefined;
  }
}

/**
 * @internal Adds each package root in `queue`, and every package its dependencies reach, to
 * `directories`, so their implementation bytes key the fingerprint.
 */
export function addPackageTrees(queue: string[], directories: Set<string>): void {
  const packages = new Set<string>();
  for (let root = queue.pop(); root; root = queue.pop()) {
    if (packages.has(root)) continue;
    packages.add(root);
    directories.add(root);
    const importer = path.join(root, "package.json");
    const manifest = JSON.parse(fs.readFileSync(importer, "utf8"));
    for (const name of Object.keys(manifest.dependencies ?? {})) {
      if (!name.startsWith("@types/")) queue.push(packageRoot(name, importer));
    }
    for (const name of Object.keys(manifest.optionalDependencies ?? {})) {
      try {
        queue.push(packageRoot(name, importer));
      } catch {
        /* Optional dependency absent. */
      }
    }
  }
}

/** @internal Kept separate to verify changed/deleted compiler dependencies. */
export async function fingerprintMdxFiles(directories: string[]): Promise<string> {
  const files = new Set<string>();
  const seen = new Set<string>();
  function visit(directory: string): void {
    const real = fs.realpathSync(directory);
    if (seen.has(real)) return;
    seen.add(real);
    for (const entry of fs.readdirSync(real, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const file = path.join(real, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (
        entry.isFile() &&
        RUNTIME_FILE.test(entry.name) &&
        !/\.d\.[cm]?ts$|\.(?:test|spec)\.[jt]sx?$/.test(entry.name)
      )
        files.add(file);
      // An untracked symlink inside a compiler package could hide an input.
      else if (entry.isSymbolicLink()) throw new Error("Linked compiler input");
    }
  }
  for (const directory of directories) visit(directory);
  const hash = createHash("sha256");
  let bytes = 0;
  for (const file of [...files].sort()) {
    const contents = fs.readFileSync(file);
    bytes += contents.byteLength;
    if (bytes > MAX_FINGERPRINT_BYTES) throw new Error("Compiler fingerprint size limit");
    hash.update(JSON.stringify([file, contents.byteLength]));
    hash.update(contents);
  }
  return hash.digest("hex");
}
