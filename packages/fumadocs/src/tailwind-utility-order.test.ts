import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postcss, { type AtRule, type Container, type Document, type Node, type Rule } from "postcss";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const tailwindDir = path.dirname(require.resolve("tailwindcss/package.json"));
const sharedBundle = fileURLToPath(
  new URL("../styles/bundles/shared-framework.css", import.meta.url),
);

/** An app stylesheet that imports the docs theme after Tailwind, built by the app's own Tailwind. */
async function buildAppStylesheet(
  candidates: string[],
  tailwind = '@import "tailwindcss";',
): Promise<string> {
  const compiler = await compile(`${tailwind}\n@import "${sharedBundle}";\n`, {
    base: path.dirname(sharedBundle),
    async loadStylesheet(id, base) {
      const file =
        id === "tailwindcss" ? path.join(tailwindDir, "index.css") : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: fs.readFileSync(file, "utf8") };
    },
  });
  return compiler.build(candidates);
}

/**
 * The rule that sets `property` on an element carrying every class in `classes`, when the
 * viewport matches every media query: the one ranked last by cascade layer, then source order.
 * Within a layer, rules in a nested layer rank below the layer's own rules.
 */
function winningClass(css: string, classes: string[], property: string): string | undefined {
  const root = postcss.parse(css);
  const layerOrder: string[] = [];
  const declareLayer = (name: string) => {
    if (!layerOrder.includes(name)) layerOrder.push(name);
  };
  let best: { rank: number[]; selector: string } | undefined;
  let index = 0;

  root.walk((node) => {
    if (node.type === "atrule" && node.name === "layer") {
      const parents = layerPath(node.parent);
      for (const name of node.params.split(",")) declareLayer([...parents, name.trim()].join("."));
      return;
    }
    if (node.type !== "decl" || node.prop !== property) return;
    const rule = closestRule(node);
    const matched = classes.find((name) => rule?.selector === `.${escapeClass(name)}`);
    if (!rule || !matched) return;
    const layers = layerPath(rule.parent);
    // Each layer, then the rules directly in it, which outrank its nested layers.
    const rank = layers.map((_, i) => layerOrder.indexOf(layers.slice(0, i + 1).join(".")));
    rank.push(Infinity, index++);
    if (!best || compareRanks(rank, best.rank) > 0) best = { rank, selector: matched };
  });
  return best?.selector;
}

function closestRule(node: Node): Rule | undefined {
  let current = node.parent as Node | undefined;
  while (current && current.type !== "rule") current = current.parent as Node | undefined;
  return current as Rule | undefined;
}

function layerPath(node: Container | Document | undefined): string[] {
  const names: string[] = [];
  for (let current = node; current && current.type !== "root"; current = current.parent) {
    if (current.type === "atrule" && (current as AtRule).name === "layer") {
      names.unshift((current as AtRule).params);
    }
  }
  return names;
}

function compareRanks(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i] ?? -1;
    const right = b[i] ?? -1;
    if (left !== right) return left < right ? -1 : 1;
  }
  return 0;
}

const escapeClass = (name: string) => name.replace(/[:[\]/.()]/g, "\\$&");

describe("Tailwind utilities from the theme bundle", () => {
  it("let the app's responsive utilities override the theme's compiled ones", async () => {
    // The theme's compiled stylesheet has its own `.grid-cols-2`.
    const css = await buildAppStylesheet(["grid", "grid-cols-2", "sm:grid-cols-3"]);

    expect(winningClass(css, ["grid-cols-2", "sm:grid-cols-3"], "grid-template-columns")).toBe(
      "sm:grid-cols-3",
    );
  });

  it("keep the theme's own responsive classes working when the app uses the base class", async () => {
    // The docs layout's mobile header is `flex md:hidden`; the app uses `flex` itself.
    const css = await buildAppStylesheet(["flex"]);

    expect(winningClass(css, ["flex", "md:hidden"], "display")).toBe("md:hidden");
    expect(css).toContain(".md\\:layout\\:\\[--fd-sidebar-width\\:268px\\]");
  });

  it("build in apps whose Tailwind config the theme's `@apply` classes don't resolve against", async () => {
    // A prefix makes `@apply ps-6` invalid, and without breakpoints `@apply sm:ms-4` is.
    await expect(
      buildAppStylesheet(["tw:flex"], '@import "tailwindcss" prefix(tw);'),
    ).resolves.toContain(".tw\\:flex");
    await expect(
      buildAppStylesheet(["flex"], '@import "tailwindcss";\n@theme { --breakpoint-*: initial; }'),
    ).resolves.toContain(".flex");
  });
});
