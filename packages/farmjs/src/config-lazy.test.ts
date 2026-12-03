import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Plugin, ResolvedConfig } from "vite";
import { afterEach, expect, it, vi } from "vitest";

// Farm imports `@farming-labs/farmjs/config` on every `farm dev` to apply withDocs(). The MDX
// toolchain and the docs build helpers must load only once a page compiles or a build runs.
const loaded = vi.hoisted(() => new Set<string>());
vi.mock("@mdx-js/rollup", async (original) => {
  loaded.add("@mdx-js/rollup");
  return original();
});
vi.mock("@farming-labs/docs/build", async (original) => {
  loaded.add("@farming-labs/docs/build");
  return original();
});

let root: string | undefined;
afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
});

const hook = (value: unknown): Function =>
  typeof value === "function" ? value : (value as { handler: Function }).handler;

it("applies withDocs() without loading the MDX toolchain, then compiles on the first page", async () => {
  const { withDocs } = await import("./config.js");
  const config = withDocs({});
  expect([...loaded]).toEqual([]);

  root = await fs.mkdtemp(path.join(os.tmpdir(), "farmjs-config-lazy-"));
  const plugins = ((config.vite as { plugins: unknown[] }).plugins.flat() as Plugin[]).filter(
    Boolean,
  );
  const compiler = plugins.find((plugin) => plugin.name === "@mdx-js/rollup")!;
  const resolved = {
    root,
    mode: "development",
    command: "serve",
    cacheDir: path.join(root, ".cache"),
    build: { watch: null },
  } as unknown as ResolvedConfig;
  const context = { environment: { config: resolved } };
  await hook(compiler.config).call(context, {}, { command: "serve", mode: "development" });
  await hook(compiler.configResolved).call(context, resolved);
  expect([...loaded]).toEqual([]);

  const result = await hook(compiler.transform).call(
    context,
    "# Hello\n",
    path.join(root, "page.mdx"),
  );
  expect(loaded.has("@mdx-js/rollup")).toBe(true);
  expect(result.code).toContain("Hello");
});
