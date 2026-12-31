import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import matter from "gray-matter";
import { resolveDocsAudienceMdxContent } from "@farming-labs/docs";
import type { ResolvedConfig } from "vite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  digestDocsAudienceSource,
  parseDocsAudienceProjections,
  projectDocsAudienceContent,
} from "./audience-projections.js";
import { docsAudienceProjectionsBundle } from "./audience-projections-plugin.js";
import { renderDocsAudienceProjectionsBundle } from "./audience-projections-render.js";

let rootDir: string;

function write(name: string, content: string) {
  const file = path.join(rootDir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const TAGGED_PAGE = [
  "---",
  "title: Guide",
  "---",
  "# Guide",
  "",
  "Shared intro.",
  "",
  "<Agent>",
  "Agent-only steps.",
  "</Agent>",
  "",
  "<Human>",
  "Human-only walkthrough.",
  "</Human>",
  "",
  "```mdx",
  "<Agent>literal, not a tag</Agent>",
  "```",
  "",
].join("\n");

async function evaluateBundle(source: string): Promise<string | undefined> {
  const module = (await import(
    `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
  )) as { bundledAudienceProjections?: string };
  return module.bundledAudienceProjections;
}

beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "farm-docs-audience-"));
  write("src/app/docs/guide/page.mdx", TAGGED_PAGE);
  write("src/app/docs/guide/agent.md", "# Guide for agents\n\n<Human>Not for agents.</Human>\n");
  write("src/app/docs/plain/page.md", "---\ntitle: Plain\n---\n# Plain\n\nNo audience tags.\n");
});

afterEach(() => {
  fs.rmSync(rootDir, { recursive: true, force: true });
});

describe("renderDocsAudienceProjectionsBundle", () => {
  it("projects each tagged page the way the server would, keyed by its body", async () => {
    const projections = parseDocsAudienceProjections(
      await evaluateBundle(
        renderDocsAudienceProjectionsBundle([path.join(rootDir, "src/app/docs")]),
      ),
    );

    const bodies = ["src/app/docs/guide/page.mdx", "src/app/docs/guide/agent.md"].map(
      (file) => matter(fs.readFileSync(path.join(rootDir, file), "utf-8")).content,
    );
    expect([...projections.keys()].sort()).toEqual(bodies.map(digestDocsAudienceSource).sort());
    for (const body of bodies) {
      expect(projections.get(digestDocsAudienceSource(body))).toEqual([
        resolveDocsAudienceMdxContent(body, "human"),
        resolveDocsAudienceMdxContent(body, "agent"),
      ]);
    }
    const [human, agent] = projections.get(digestDocsAudienceSource(bodies[0]!))!;
    expect(human).toContain("Human-only walkthrough.");
    expect(human).not.toContain("Agent-only steps.");
    expect(agent).toContain("Agent-only steps.");
    expect(agent).not.toContain("Human-only walkthrough.");
    expect(human).toContain("<Agent>literal, not a tag</Agent>");
  });

  it("renders an empty snapshot for a directory that does not exist", async () => {
    const projections = parseDocsAudienceProjections(
      await evaluateBundle(renderDocsAudienceProjectionsBundle([path.join(rootDir, "missing")])),
    );
    expect(projections.size).toBe(0);
  });
});

describe("parseDocsAudienceProjections", () => {
  it("keeps only well-formed entries and treats malformed JSON as empty", () => {
    expect(parseDocsAudienceProjections(undefined).size).toBe(0);
    expect(parseDocsAudienceProjections("{not json").size).toBe(0);
    const parsed = parseDocsAudienceProjections(
      JSON.stringify({ good: ["human", "agent"], short: ["human"], wrong: [1, 2] }),
    );
    expect([...parsed.keys()]).toEqual(["good"]);
  });
});

describe("projectDocsAudienceContent without a build snapshot", () => {
  it("projects at request time", () => {
    const { content } = matter(TAGGED_PAGE);
    expect(projectDocsAudienceContent(content, "human")).toBe(
      resolveDocsAudienceMdxContent(content, "human"),
    );
    expect(projectDocsAudienceContent(content, "agent")).toBe(
      resolveDocsAudienceMdxContent(content, "agent"),
    );
  });
});

describe("docsAudienceProjectionsBundle", () => {
  const load = async (
    plugin: ReturnType<typeof docsAudienceProjectionsBundle>,
    id: string,
    ssr?: boolean,
  ) => {
    const { filter, handler } = plugin.load as unknown as {
      filter: { id: RegExp };
      handler: (id: string, options?: { ssr?: boolean }) => Promise<string | undefined>;
    };
    // The bundler calls the hook only for the ids its filter lets through.
    if (!filter.id.test(id)) return undefined;
    return handler(id, ssr === undefined ? undefined : { ssr });
  };

  it("replaces only the bundle module, in builds, from Farm's content directory", async () => {
    const plugin = docsAudienceProjectionsBundle({ configPath: "missing.config.ts" });
    expect(plugin.apply).toBe("build");
    (plugin.configResolved as (config: ResolvedConfig) => void)({
      root: rootDir,
    } as ResolvedConfig);

    expect(await load(plugin, "/app/node_modules/other/index.js", true)).toBeUndefined();
    expect(
      await load(
        plugin,
        "/app/node_modules/@farming-labs/farmjs/dist/audience-projections-bundle.js",
        false,
      ),
    ).toBeUndefined();

    const source = await load(
      plugin,
      "/app/node_modules/@farming-labs/farmjs/dist/audience-projections-bundle.js?v=1",
      true,
    );
    const projections = parseDocsAudienceProjections(await evaluateBundle(source!));
    const body = matter(TAGGED_PAGE).content;
    expect(projections.get(digestDocsAudienceSource(body))?.[0]).toBe(
      resolveDocsAudienceMdxContent(body, "human"),
    );
  });

  it("reads an explicit content directory instead of the app directory", async () => {
    write("content/page.mdx", "# Elsewhere\n\n<Agent>Elsewhere agent.</Agent>\n");
    const plugin = docsAudienceProjectionsBundle({
      configPath: "missing.config.ts",
      contentDir: "content",
    });
    (plugin.configResolved as (config: ResolvedConfig) => void)({
      root: rootDir,
    } as ResolvedConfig);
    const projections = parseDocsAudienceProjections(
      await evaluateBundle((await load(plugin, "/x/audience-projections-bundle.ts", true))!),
    );
    expect(projections.size).toBe(1);
    expect([...projections.values()][0]?.[1]).toContain("Elsewhere agent.");
  });
});
