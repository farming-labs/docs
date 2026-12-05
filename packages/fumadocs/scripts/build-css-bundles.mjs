import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const postcss = require("postcss");
const packageDir = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const stylesDir = path.join(packageDir, "styles");
const bundlesDir = path.join(stylesDir, "bundles");

const importPattern = /@import\s+(?:url\()?["']([^"']+)["']\)?[^;]*;/g;

function resolveCssImport(specifier, fromFile) {
  if (specifier.startsWith(".")) {
    return path.resolve(path.dirname(fromFile), specifier);
  }

  if (specifier.startsWith("fumadocs-ui/")) {
    const packageJson = require.resolve("fumadocs-ui/package.json", { paths: [packageDir] });
    const filePath = path.join(path.dirname(packageJson), specifier.slice("fumadocs-ui/".length));

    if (existsSync(filePath)) {
      return filePath;
    }
  }

  return require.resolve(specifier, { paths: [packageDir] });
}

async function inlineCss(filePath, stack = []) {
  if (stack.includes(filePath)) {
    throw new Error(`Circular CSS import detected: ${[...stack, filePath].join(" -> ")}`);
  }

  const content = (await readFile(filePath, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  let output = "";
  let cursor = 0;

  for (const match of content.matchAll(importPattern)) {
    output += content.slice(cursor, match.index);
    const importedFile = resolveCssImport(match[1], filePath);
    output += await inlineCss(importedFile, [...stack, filePath]);
    output += "\n";
    cursor = match.index + match[0].length;
  }

  output += content.slice(cursor);
  return output;
}

function normalizeGeneratedCss(css) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return `${withoutComments
    .replace(/\r\n/g, "\n")
    .replace(/[\t ]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()}\n`;
}

/**
 * Tailwind 3 emits application utilities without cascade layers. Browsers give
 * every unlayered rule priority over layered rules, even when the docs theme is
 * loaded later. Farm's adapter serves this compatibility bundle only inside
 * its standalone docs document, so flatten the already-compiled framework
 * layers without changing the universal theme CSS users import globally.
 */
function flattenCascadeLayers(css) {
  const root = postcss.parse(css);
  root.walkAtRules("layer", (rule) => {
    if (rule.nodes) rule.replaceWith(...rule.nodes);
    else rule.remove();
  });
  return normalizeGeneratedCss(root.toString());
}

function resolveStylesheet(file) {
  return file.startsWith("fumadocs-ui/")
    ? resolveCssImport(file, path.join(stylesDir, "index.css"))
    : path.join(stylesDir, file);
}

async function inlineBundle(name, files) {
  const parts = [];

  for (const file of files) {
    parts.push(await inlineCss(resolveStylesheet(file)));
  }

  const css = normalizeGeneratedCss(parts.join("\n"));
  if (importPattern.test(css)) {
    throw new Error(`Generated bundle ${name} still contains @import rules`);
  }

  return css;
}

/**
 * The compiled Fumadocs stylesheet is a second Tailwind build. Imported into an app's own Tailwind
 * build, its utilities land in the app's `utilities` layer after the app's, so for every class both
 * builds generate, the theme's copy wins on source order: the theme's `.grid-cols-2` beat an app's
 * `sm:grid-cols-3`. Nested one layer down, they rank below every utility the app's Tailwind
 * generates, and still above the app's base and component styles, as before.
 */
const COMPILED_UTILITIES_LAYER = "farming-labs-theme";

function nestCompiledUtilities(css) {
  const root = postcss.parse(css);
  let nested = 0;
  root.each((node) => {
    if (node.type !== "atrule" || node.name !== "layer" || node.params !== "utilities") return;
    if (!node.nodes) return;
    const layer = postcss.atRule({
      name: "layer",
      params: COMPILED_UTILITIES_LAYER,
      raws: { afterName: " ", between: " " },
    });
    layer.append([...node.nodes]);
    node.append(layer);
    nested++;
  });
  if (nested === 0) {
    throw new Error("Found no compiled @layer utilities in the shared bundle");
  }
  return normalizeGeneratedCss(root.toString());
}

/**
 * With its compiled utilities ranked below the app's, the theme's own elements would lose to them
 * as well: an app's `.flex` beat the theme's `md:hidden`. So the app's Tailwind gets the inputs
 * Fumadocs is compiled from, and generates the theme's classes in the same sorted set as its own:
 * the class lists (`@source inline`), the custom utilities and variants, and the `@theme` tokens.
 * The tokens are declared `@theme reference`, so the app's utilities use the `--color-fd-*`
 * variables the compiled stylesheet and the active theme set, and no second copy is emitted.
 * The typography plugin is left out; `prose` stays compiled.
 *
 * Custom utilities that `@apply` other classes (`fd-steps`, `fd-step`) stay compiled too. The app's
 * Tailwind resolves `@apply` against its own config, so it fails the app's build when the app sets
 * a `prefix()` or drops a breakpoint the utility applies (`sm:ms-4`). Steps puts those classes on
 * elements that carry no other class, so leaving them compiled changes nothing.
 */
async function fumadocsTailwindInputs() {
  const tokens = [];
  const directives = [];

  for (const file of ["fumadocs-ui/css/neutral.css", "fumadocs-ui/css/preset.css"]) {
    const root = postcss.parse(await inlineCss(resolveStylesheet(file)));
    root.each((node) => {
      if (node.type !== "atrule") return;
      if (node.name === "theme") {
        node.each((decl) => {
          if (decl.type === "decl" && decl.prop.startsWith("--")) {
            tokens.push(postcss.decl({ prop: decl.prop, value: decl.value }));
          }
        });
      } else if (node.name === "utility") {
        let applies = false;
        node.walkAtRules("apply", () => {
          applies = true;
        });
        if (!applies) directives.push(node.clone());
      } else if (["source", "custom-variant"].includes(node.name)) {
        directives.push(node.clone());
      } else if (node.name === "variant") {
        // Fumadocs still defines variants with the older top-level `@variant` form.
        directives.push(node.clone({ name: "custom-variant" }));
      }
    });
  }

  if (tokens.length === 0 || !directives.some((node) => node.name === "source")) {
    throw new Error("Found no Tailwind inputs in fumadocs-ui's preset");
  }

  const root = postcss.root();
  root.append(postcss.atRule({ name: "theme", params: "reference" }).append(tokens));
  root.append(directives);
  return normalizeGeneratedCss(root.toString());
}

await mkdir(bundlesDir, { recursive: true });

const sharedFrameworkCss = await inlineBundle("shared-framework", [
  "fumadocs-ui/dist/style.css",
  "base.css",
  "framework.css",
]);
await writeFile(
  path.join(bundlesDir, "shared-framework.css"),
  `${nestCompiledUtilities(sharedFrameworkCss)}\n${await fumadocsTailwindInputs()}`,
);
// The browser bundle never passes through Tailwind, so it keeps one flat cascade and gets no
// Tailwind inputs.
await writeFile(
  path.join(bundlesDir, "browser-framework.css"),
  flattenCascadeLayers(sharedFrameworkCss),
);
