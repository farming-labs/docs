import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const tailwindDir = path.dirname(require.resolve("tailwindcss/package.json"));
const sharedBundle = fileURLToPath(
  new URL("../styles/bundles/shared-framework.css", import.meta.url),
);
const browserBundle = fileURLToPath(
  new URL("../styles/bundles/browser-framework.css", import.meta.url),
);

/** An app stylesheet that imports the docs theme, built by the app's own Tailwind. */
async function buildAppStylesheet(candidates: string[]): Promise<string> {
  const compiler = await compile(
    `@import "tailwindcss";
@import "${sharedBundle}";
@custom-variant dark (&:is(.dark *));
`,
    {
      base: path.dirname(sharedBundle),
      async loadStylesheet(id, base) {
        const file =
          id === "tailwindcss" ? path.join(tailwindDir, "index.css") : path.resolve(base, id);
        return { path: file, base: path.dirname(file), content: fs.readFileSync(file, "utf8") };
      },
    },
  );
  return compiler.build(candidates);
}

const count = (css: string, text: string) => css.split(text).length - 1;

describe("Fumadocs theme tokens", () => {
  it("give the app's components the fd-* utilities, on the theme's variables", async () => {
    const css = await buildAppStylesheet([
      "bg-fd-foreground",
      "dark:bg-fd-card",
      "text-fd-muted-foreground/50",
      "border-fd-diff-add",
      "animate-fd-fade-in",
    ]);

    expect(css).toMatch(/\.bg-fd-foreground \{\s*background-color: var\(--color-fd-foreground\b/);
    expect(css).toMatch(
      /\.dark\\:bg-fd-card:is\(\.dark \*\) \{\s*background-color: var\(--color-fd-card\b/,
    );
    expect(css).toContain("var(--color-fd-muted-foreground");
    expect(css).toContain("var(--color-fd-diff-add");
    expect(css).toMatch(/\.animate-fd-fade-in \{\s*animation: var\(--animate-fd-fade-in\b/);
    // The variables keep the values the theme sets for light and dark; no second copy is emitted.
    const bundle = fs.readFileSync(browserBundle, "utf8");
    expect(count(css, "--color-fd-foreground:")).toBe(count(bundle, "--color-fd-foreground:"));
  });

  it("leave @theme out of the browser bundle, which skips Tailwind", () => {
    expect(fs.readFileSync(browserBundle, "utf8")).not.toContain("@theme");
  });
});
