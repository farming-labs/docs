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
 * Fumadocs ships its stylesheet compiled, so the app's own Tailwind never sees the `@theme` tokens
 * Fumadocs declares and generates no `fd-*` utilities (`bg-fd-card`, `dark:text-fd-primary`,
 * `animate-fd-fade-in`) for the app's components. Declaring the same tokens as `@theme reference`
 * makes Tailwind generate those utilities on the `--color-fd-*` variables the compiled stylesheet
 * and the active theme set, without emitting a second copy of the variables.
 */
async function fumadocsThemeReference() {
  const declarations = [];

  for (const file of ["fumadocs-ui/css/lib/default-colors.css", "fumadocs-ui/css/lib/base.css"]) {
    const root = postcss.parse(await readFile(resolveStylesheet(file), "utf8"));
    root.walkAtRules("theme", (rule) => {
      rule.each((node) => {
        if (node.type === "decl" && node.prop.startsWith("--")) {
          declarations.push(`  ${node.prop}: ${node.value};`);
        }
      });
    });
  }

  if (declarations.length === 0) {
    throw new Error("Found no @theme tokens in fumadocs-ui");
  }

  return `@theme reference {\n${declarations.join("\n")}\n}\n`;
}

await mkdir(bundlesDir, { recursive: true });

const sharedFrameworkCss = await inlineBundle("shared-framework", [
  "fumadocs-ui/dist/style.css",
  "base.css",
  "framework.css",
]);
await writeFile(
  path.join(bundlesDir, "shared-framework.css"),
  `${sharedFrameworkCss}\n${await fumadocsThemeReference()}`,
);
// The browser bundle never passes through Tailwind, so it gets no `@theme` block.
await writeFile(
  path.join(bundlesDir, "browser-framework.css"),
  flattenCascadeLayers(sharedFrameworkCss),
);
