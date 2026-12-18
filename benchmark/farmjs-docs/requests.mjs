import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { cpus, loadavg, release } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [site, ...roots] = process.argv.slice(2);
const contentDir = resolve(site);
const config = {
  entry: "docs",
  contentDir,
  search: { provider: "simple", maxResults: 12 },
  robots: true,
  sitemap: true,
  telemetry: false,
};
const queries = ["installation", "routing", "server functions", "no-such-topic-3847"];
const orders = [
  [0, 1, 2],
  [2, 1, 0],
  [1, 2, 0],
  [0, 2, 1],
  [2, 0, 1],
  [1, 0, 2],
];
const variants = ["baseline", "control", "candidate"];
const warmups = 6;
const runs = 24;

async function load(root) {
  const from = createRequire(resolve(root, "package.json"));
  return import(pathToFileURL(from.resolve("@farming-labs/farmjs/server")));
}

async function get(handle, route) {
  const response = await handle(new Request("https://example.test" + route));
  assert.equal(response?.status, 200, route);
  return [Object.fromEntries(response.headers), await response.text()];
}

if (roots[0] === "--sample") {
  const { createFarmDocsRuntimeHandler } = await load(roots[1]);
  const route = "/api/docs?query=" + queries[0];
  global.gc();
  const before = process.memoryUsage().heapUsed;
  const usage = process.cpuUsage();
  const start = performance.now();
  const handle = createFarmDocsRuntimeHandler(config, { immutableContent: true });
  const response = await get(handle, route);
  const wallMs = performance.now() - start;
  const { user, system } = process.cpuUsage(usage);
  global.gc();
  const heapMiB = (process.memoryUsage().heapUsed - before) / 1024 ** 2;
  assert.deepEqual(await get(handle, route), response);
  const digest = createHash("sha256").update(JSON.stringify(response)).digest("hex");
  console.log(JSON.stringify({ wallMs, cpuMs: (user + system) / 1000, heapMiB, digest }));
} else {
  const fresh = roots[0] === "--first-search";
  if (fresh) roots.shift();
  assert.equal(
    roots.length,
    3,
    "Pass a docs directory and installed baseline, control and candidate roots.",
  );
  const corpus = createHash("sha256");
  let bytes = 0;
  for (const name of readdirSync(contentDir, { recursive: true }).sort()) {
    if (!/\.mdx?$/.test(name)) continue;
    const contents = readFileSync(join(contentDir, name));
    bytes += contents.byteLength;
    corpus.update(name.replaceAll("\\", "/")).update("\0").update(contents).update("\0");
  }

  const adapters = await Promise.all(
    roots.map(async (root) => {
      const { createFarmDocsRuntimeHandler, listFarmDocsPages, getFarmDocsPageDataPath } =
        await load(root);
      const create = () => createFarmDocsRuntimeHandler(config, { immutableContent: true });
      const search = create();
      return {
        list: () => listFarmDocsPages(config),
        robots: () => get(create(), "/robots.txt"),
        markdown: () => get(create(), "/docs.md"),
        async data(routes) {
          const handle = create();
          const output = [];
          for (const route of routes)
            output.push(await get(handle, getFarmDocsPageDataPath(route)));
          return output;
        },
        async search() {
          const output = [];
          for (const query of queries)
            output.push(await get(search, "/api/docs?query=" + encodeURIComponent(query)));
          return output;
        },
      };
    }),
  );

  const routes = adapters[0].list();
  assert(routes.length > 0 && routes.includes("/docs"));
  function summarize(samples) {
    const sorted = samples.toSorted((a, b) => a - b);
    return {
      median: (sorted[runs / 2 - 1] + sorted[runs / 2]) / 2,
      p95: sorted[Math.ceil(runs * 0.95) - 1],
      samples,
    };
  }

  const results = {};
  const jobs = fresh ? ["firstSearch"] : Object.keys(adapters[0]);
  for (const job of jobs) {
    const samples = variants.map(() => []);
    const divisor = job === "search" ? queries.length : 1;
    let expected;
    for (let round = -warmups; round < runs; round++) {
      for (const i of orders[(round + warmups) % orders.length]) {
        let actual, sample;
        if (fresh) {
          const output = execFileSync(
            process.execPath,
            ["--expose-gc", fileURLToPath(import.meta.url), contentDir, "--sample", roots[i]],
            { encoding: "utf8" },
          );
          const { digest, ...measurements } = JSON.parse(output);
          actual = digest;
          sample = measurements;
        } else {
          const usage = process.cpuUsage();
          const start = performance.now();
          actual = await adapters[i][job](routes);
          const elapsed = performance.now() - start;
          const { user, system } = process.cpuUsage(usage);
          sample = { wallMs: elapsed / divisor, cpuMs: (user + system) / 1000 / divisor };
        }
        expected ??= actual;
        assert.deepEqual(actual, expected, job + " response mismatch for " + variants[i]);
        if (round >= 0) samples[i].push(sample);
      }
    }
    results[job] = Object.fromEntries(
      variants.map((name, i) => [
        name,
        Object.fromEntries(
          Object.keys(samples[i][0]).map((key) => [
            key,
            summarize(samples[i].map((row) => row[key])),
          ]),
        ),
      ]),
    );
    console.error(
      job,
      variants.map((name) => results[job][name].wallMs.median.toFixed(2)).join(" / "),
    );
  }
  console.log(
    JSON.stringify(
      {
        node: process.version,
        platform: process.platform,
        os: release(),
        cpu: cpus()[0].model,
        load: loadavg(),
        corpus: corpus.digest("hex"),
        bytes,
        pages: routes.length,
        queries,
        warmups,
        runs,
        results,
      },
      null,
      2,
    ),
  );
}
