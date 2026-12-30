import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { build, type Plugin, type ResolvedConfig } from "vite";
import { docsMdx } from "./vite.js";
import * as fingerprint from "./mdx-compiler-fingerprint.js";

const { compiled, transformed } = vi.hoisted(() => ({
  compiled: vi.fn(),
  transformed: vi.fn(),
}));
vi.mock("@mdx-js/rollup", async (original) => {
  const actual = await original<typeof import("@mdx-js/rollup")>();
  return {
    ...actual,
    default: (...args: Parameters<typeof actual.default>) => {
      const plugin = actual.default(...args);
      return {
        ...plugin,
        transform(...input: Parameters<typeof plugin.transform>) {
          transformed(input[1]);
          if (/\.mdx?$/.test(input[1])) compiled(input[1]);
          return plugin.transform(...input);
        },
      };
    },
  };
});

let root: string;
let lastSourceMaps: unknown[];
const source =
  "# Cached page\n\nimport Demo from './demo.tsx'\n\n<Demo />\n\n```ts\nconst answer = 42;\n```\n";
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "farm-mdx-vite-"));
  await fs.writeFile(path.join(root, "page.mdx"), source);
  await fs.writeFile(
    path.join(root, "demo.tsx"),
    "export default function Demo(){return 'before-component-edit'}",
  );
  compiled.mockClear();
  transformed.mockClear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

async function bundle(
  options: Parameters<typeof docsMdx>[0] = {},
  mode = "production",
  plugins = docsMdx(options),
) {
  const output = await build({
    root,
    mode,
    configFile: false,
    cacheDir: path.join(root, ".cache"),
    logLevel: "silent",
    plugins: [plugins],
    build: {
      write: false,
      minify: false,
      sourcemap: true,
      rollupOptions: {
        input: path.join(root, "page.mdx"),
        external: [/^react\//],
        preserveEntrySignatures: "strict",
      },
    },
  });
  if (!("output" in output)) throw new Error("Expected a single build output");
  lastSourceMaps = output.output
    .filter((item) => item.type === "chunk")
    .map((item) => JSON.parse(JSON.stringify(item.map)));
  return output.output
    .filter((item) => item.type === "chunk")
    .map((item) => item.code)
    .join("\n");
}

describe("Farm MDX production cache", { timeout: 20_000 }, () => {
  it("skips non-Markdown transform hooks while preserving both MD and MDX output", async () => {
    await fs.writeFile(path.join(root, "nested.md"), "# Plain Markdown\n\nNested content.\n");
    await fs.writeFile(
      path.join(root, "page.mdx"),
      source + "\nimport Nested from './nested.md'\n\n<Nested />\n",
    );
    const unfiltered = docsMdx({ buildCache: false }) as Plugin[];
    const compiler = unfiltered.find((plugin) => plugin.name === "@mdx-js/rollup")!;
    if (!compiler.transform || typeof compiler.transform === "function") {
      throw new Error("Expected a filtered transform hook");
    }
    // Simulate hosts that do not support hook filters: the handler must still
    // delegate to the MDX compiler's own file filter without changing output.
    compiler.transform = compiler.transform.handler;
    const baseline = await bundle({}, "production", unfiltered);
    const baselineMaps = lastSourceMaps;
    const transformedFiles = () => transformed.mock.calls.map(([id]) => path.basename(id));
    expect(transformedFiles()).toContain("demo.tsx");

    transformed.mockClear();
    expect(await bundle({ buildCache: false })).toBe(baseline);
    expect(lastSourceMaps).toEqual(baselineMaps);
    expect(transformedFiles().sort()).toEqual(["nested.md", "page.mdx"]);
  });

  it("leaves virtual modules excluded by the MDX compiler untouched", async () => {
    const virtualId = "\0virtual:docs-component.mdx";
    const virtual: Plugin = {
      name: "virtual-docs-component",
      resolveId(id) {
        if (id === "virtual:docs-component") return virtualId;
      },
      load(id) {
        if (id === virtualId)
          return "export default function Virtual(){return 'virtual-component'}";
      },
    };
    await fs.writeFile(
      path.join(root, "page.mdx"),
      source + "\nimport Virtual from 'virtual:docs-component'\n\n<Virtual />\n",
    );
    const uncached = await bundle({}, "production", [docsMdx({ buildCache: false }), virtual]);
    expect(uncached).toContain("virtual-component");
    expect(await bundle({}, "production", [docsMdx(), virtual])).toBe(uncached);
    expect(await bundle({}, "production", [docsMdx(), virtual])).toBe(uncached);
  });

  it("keys the captured compiler themes rather than a later mutation of the options", async () => {
    const options = { codeBlockThemes: { dark: "github-dark" } };
    const original = docsMdx(options);
    options.codeBlockThemes.dark = "vesper";
    const originalOutput = await bundle({}, "production", original);
    expect(await bundle(options)).not.toBe(originalOutput);
    expect(compiled).toHaveBeenCalledTimes(2);
  });

  it("disables reuse when the same plugin is configured again with caching off", async () => {
    const options = { buildCache: true };
    const plugin = docsMdx(options);
    await bundle({}, "production", plugin);
    options.buildCache = false;
    await bundle({}, "production", plugin);
    expect(compiled).toHaveBeenCalledTimes(2);
  });

  it("preserves build output while skipping MDX compilation in a subsequent build", async () => {
    const uncached = await bundle({ buildCache: false });
    const uncachedMaps = lastSourceMaps;
    const cold = await bundle();
    expect(cold).toBe(uncached);
    expect(lastSourceMaps).toEqual(uncachedMaps);
    expect(compiled).toHaveBeenCalledTimes(2);
    expect(await bundle()).toBe(cold);
    expect(lastSourceMaps).toEqual(uncachedMaps);
    expect(compiled).toHaveBeenCalledTimes(2);
  });

  it("compiles a page once for two builds that run together, as Farm.js's do", async () => {
    const uncached = await bundle({ buildCache: false });
    compiled.mockClear();
    // Farm.js reads vite.config.ts for each build, so each has its own docsMdx().
    expect(await Promise.all([bundle(), bundle()])).toEqual([uncached, uncached]);
    expect(compiled).toHaveBeenCalledTimes(1);
  });

  it("gives builds that differ in what they compile their own output", async () => {
    const dark = { codeBlockThemes: { light: "github-light-default", dark: "vesper" } };
    const uncached = await bundle({ buildCache: false });
    const uncachedDark = await bundle({ ...dark, buildCache: false });
    expect(uncachedDark).not.toBe(uncached);

    await bundle();
    compiled.mockClear();
    expect(await bundle()).toBe(uncached);
    expect(compiled).not.toHaveBeenCalled();
    expect(await bundle(dark)).toBe(uncachedDark);
    expect(compiled).toHaveBeenCalledTimes(1);
    // Together, how often they compile depends on which one asks for the page first.
    expect(await Promise.all([bundle(), bundle(dark)])).toEqual([uncached, uncachedDark]);
  });

  it("recompiles edited MDX and changed themes", async () => {
    const cold = await bundle();
    await fs.writeFile(path.join(root, "page.mdx"), source.replace("Cached page", "Edited page"));
    expect(await bundle()).toContain("Edited page");
    expect(compiled).toHaveBeenCalledTimes(2);
    const themed = await bundle({
      codeBlockThemes: { light: "github-light-default", dark: "vesper" },
    });
    expect(themed).not.toBe(cold);
    expect(compiled).toHaveBeenCalledTimes(3);
  });

  it("rebuilds imported components even when their importing MDX is cached", async () => {
    await bundle();
    await fs.writeFile(
      path.join(root, "demo.tsx"),
      "export default function Demo(){return 'after-component-edit'}",
    );
    const output = await bundle();
    expect(output).toContain("after-component-edit");
    expect(output).not.toContain("before-component-edit");
    expect(compiled).toHaveBeenCalledTimes(1);
    await fs.unlink(path.join(root, "demo.tsx"));
    await expect(bundle()).rejects.toThrow();
  });

  it("supports opting out and preserves compilation errors after a successful build", async () => {
    await bundle();
    await bundle({ buildCache: false });
    expect(compiled).toHaveBeenCalledTimes(2);
    await fs.writeFile(path.join(root, "page.mdx"), "# Broken\n\n<Unclosed>");
    await expect(bundle()).rejects.toThrow();
    await fs.writeFile(path.join(root, "page.mdx"), source);
    expect(await bundle()).toContain("Cached page");
  });

  it("separates production and development-mode builds", async () => {
    const production = await bundle();
    const development = await bundle({}, "development");
    expect(development).not.toBe(production);
    expect(compiled).toHaveBeenCalledTimes(2);
    expect(await bundle({}, "development")).toBe(development);
    expect(compiled).toHaveBeenCalledTimes(2);
  });

  it("recompiles when a compiler fingerprint changes or cannot be established", async () => {
    const version = vi
      .spyOn(fingerprint, "fingerprintMdxCompiler")
      .mockResolvedValue("compiler-v1");
    await bundle();
    version.mockResolvedValue("compiler-v2");
    await bundle();
    expect(compiled).toHaveBeenCalledTimes(2);
    version.mockResolvedValue(undefined);
    await bundle();
    await bundle();
    expect(compiled).toHaveBeenCalledTimes(4);
  });

  it("does not cache watch transforms", async () => {
    const plugin = cacheHooks(docsMdx());
    const config = hookConfig("build", { watch: {} });
    const context = { environment: { config } };
    await plugin.config.call(context, {}, { mode: "production" });
    await plugin.configResolved.call(context, config);
    for (let i = 0; i < 2; i++)
      await plugin.transform.call(context, source, path.join(root, "page.mdx"));
    await plugin.buildEnd.call(context);
    expect(compiled).toHaveBeenCalledTimes(2);
    await expect(fs.stat(path.join(root, ".cache"))).rejects.toThrow();
  });
});

type Hook = (this: unknown, ...args: unknown[]) => Promise<unknown>;

/** The MDX plugin's hooks, called as Vite calls them, without starting a server. */
function cacheHooks(plugins: ReturnType<typeof docsMdx>) {
  const plugin = (plugins as Plugin[]).find((p) => p.name === "@mdx-js/rollup")!;
  const hook = (value: unknown) =>
    (typeof value === "function" ? value : (value as { handler: Hook }).handler) as Hook;
  return {
    config: hook(plugin.config),
    configResolved: hook(plugin.configResolved),
    transform: hook(plugin.transform),
    buildEnd: hook(plugin.buildEnd),
  };
}

function hookConfig(command: "serve" | "build", build: { watch: object | null } = { watch: null }) {
  return {
    root,
    mode: "development",
    command,
    cacheDir: path.join(root, ".cache"),
    build,
  } as ResolvedConfig;
}

/** A dev server's client and SSR environments: one config each, with the same root and mode. */
async function startDev(options: Parameters<typeof docsMdx>[0] = {}) {
  const plugin = cacheHooks(docsMdx(options));
  const environments = ["client", "ssr"].map(() => ({
    environment: { config: hookConfig("serve") },
  }));
  for (const context of environments) {
    await plugin.config.call(context, {}, { mode: "development", command: "serve" });
    await plugin.configResolved.call(context, context.environment.config);
  }
  const transform = (environment: number, code = source) =>
    plugin.transform.call(environments[environment], code, path.join(root, "page.mdx")) as Promise<{
      code: string;
    }>;
  const close = () => Promise.all(environments.map((context) => plugin.buildEnd.call(context)));
  return { transform, close };
}

describe("Farm MDX dev cache", { timeout: 20_000 }, () => {
  const devCache = () => path.join(root, ".cache", "farming-docs", "mdx-dev-v1.json");

  it("compiles a page once for its client and server modules", async () => {
    const dev = await startDev();
    const [client, server] = await Promise.all([dev.transform(0), dev.transform(1)]);
    expect(server).toEqual(client);
    expect(await dev.transform(1)).toEqual(client);
    expect(compiled).toHaveBeenCalledTimes(1);
    await dev.close();
  });

  it("shows a page opened before a restart without compiling it again", async () => {
    const uncached = await startDev({ buildCache: false });
    const expected = await uncached.transform(1);
    await uncached.close();
    await expect(fs.stat(path.join(root, ".cache"))).rejects.toThrow();
    compiled.mockClear();

    const first = await startDev();
    expect(await first.transform(1)).toEqual(expected);
    await first.close();
    await fs.stat(devCache());
    expect(compiled).toHaveBeenCalledTimes(1);

    const restarted = await startDev();
    expect(await restarted.transform(1)).toEqual(expected);
    expect(await restarted.transform(0)).toEqual(expected);
    expect(compiled).toHaveBeenCalledTimes(1);
    await restarted.close();
  });

  it("compiles an edited page again, in dev and after a restart", async () => {
    const dev = await startDev();
    await dev.transform(1);
    const edited = source.replace("Cached page", "Edited page");
    expect((await dev.transform(1, edited)).code).toContain("Edited page");
    expect(compiled).toHaveBeenCalledTimes(2);
    await dev.close();

    const restarted = await startDev();
    expect((await restarted.transform(1, edited)).code).toContain("Edited page");
    expect((await restarted.transform(1)).code).toContain("Cached page");
    expect(compiled).toHaveBeenCalledTimes(3);
    await restarted.close();
  });

  it("saves the cache shortly after pages compile, before the server closes", async () => {
    const dev = await startDev();
    await dev.transform(1);
    await vi.waitFor(() => fs.stat(devCache()), { timeout: 5_000, interval: 50 });
    await dev.close();
  });

  it("keeps dev pages in their own file, apart from production builds", async () => {
    const dev = await startDev();
    await dev.transform(1);
    await dev.close();
    // A development-mode build compiles the same code, but keeps its own entries.
    await bundle({}, "development");
    expect(compiled).toHaveBeenCalledTimes(2);
    const build = await fs.readFile(
      path.join(root, ".cache", "farming-docs", "mdx-v1.json"),
      "utf8",
    );
    const devFile = await fs.readFile(devCache(), "utf8");
    expect(JSON.parse(build)).toHaveLength(1);
    expect(JSON.parse(devFile)).toHaveLength(1);
  });
});
