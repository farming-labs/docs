import fs from "node:fs/promises";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { docsMdx } from "./vite.js";

let root: string;
let vite: ViteDevServer | undefined;
let http: Server | undefined;

async function write(file: string, contents: string) {
  await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await fs.writeFile(path.join(root, file), contents);
}

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "farm-docs-page-loaders-")));
  // A stand-in for the docs UI: a package, so Vite prebundles it, that lists the pages.
  await write(
    "node_modules/docs-ui/package.json",
    JSON.stringify({ name: "docs-ui", type: "module", exports: { ".": "./index.js" } }),
  );
  await write(
    "node_modules/docs-ui/index.js",
    `import pageLoaders from "virtual:farming-labs-farmjs/page-loaders";
export const pages = () => Object.keys(pageLoaders);
`,
  );
  await write("entry.js", 'export { pages } from "docs-ui";\n');
  await write("guide/page.mdx", "# Guide\n");
});

afterEach(async () => {
  await new Promise((resolve) => (http ? http.close(resolve) : resolve(undefined)));
  await vite?.close();
  http = vite = undefined;
  await fs.rm(root, { recursive: true, force: true });
});

describe("docsMdx page loaders", { timeout: 30_000 }, () => {
  it("keep the page list out of the prebundled UI, where the browser would cache it for good", async () => {
    vite = await createServer({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [docsMdx()],
      server: { middlewareMode: true, ws: false, fs: { allow: [root] } },
      optimizeDeps: { noDiscovery: true, include: ["docs-ui"] },
    });
    http = createHttpServer(vite.middlewares);
    await new Promise<void>((resolve) => http!.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const get = async (url: string) => {
      const response = await fetch(origin + url);
      return { cacheControl: response.headers.get("cache-control"), body: await response.text() };
    };

    const entry = await get("/entry.js");
    const uiUrl = entry.body.match(/"([^"]*\/deps\/docs-ui\.js\?v=[^"]+)"/)?.[1];
    expect(uiUrl).toBeDefined();
    const ui = await get(uiUrl!);
    // Vite caches the prebundled UI for a year under a hash that ignores which pages exist.
    expect(ui.cacheControl).toContain("immutable");
    expect(ui.body).not.toContain("guide/page.mdx");

    const listUrl = ui.body.match(
      /"(\/@id\/__x00__virtual:farming-labs-farmjs\/page-loaders)"/,
    )?.[1];
    expect(listUrl).toBeDefined();
    const list = await get(listUrl!);
    expect(list.cacheControl).toBe("no-cache");
    expect(list.body).toContain("/guide/page.mdx");

    await write("reference/page.mdx", "# Reference\n");
    await expect
      .poll(async () => (await get(listUrl!)).body, { timeout: 10_000 })
      .toContain("/reference/page.mdx");
  });
});
