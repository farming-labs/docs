// Icons configured as SVG markup render on every page: in the sidebar, beside each link that
// names one, and in the page's components. Inline, they are the same markup on every page (about
// 13 KB gzipped of every farmjs.dev page). With enough of them, pages reference each icon from a
// single sprite file instead, which a browser downloads once: its path changes with its content,
// so it is served `immutable`. The server and the browser build the same sprite from the same
// icons, so they render the same references.

/** The sprites' route; each sprite is `<prefix><content hash>.svg`. */
export const FARM_DOCS_ICON_SPRITE_PREFIX = "/__farm_docs/icons/";

/**
 * Below this much icon markup the icons stay inline: a sprite would cost a request and a moment
 * without icons on a first visit, to save less than it costs.
 */
const FARM_DOCS_ICON_SPRITE_MIN_MARKUP = 4096;

export interface FarmDocsConfiguredIcon {
  viewBox: string;
  inner: string;
}

/** A string icon's viewBox and content, as the docs UI renders it inside its own `<svg>`. */
export function parseConfiguredIcon(value: unknown): FarmDocsConfiguredIcon | null {
  if (typeof value !== "string") return null;
  const markup = value.trim();
  if (!markup) return null;
  const svgMatch = markup.match(/^<svg\b([^>]*)>([\s\S]*)<\/svg>$/i);
  return {
    inner: svgMatch?.[2] ?? markup,
    viewBox: svgMatch?.[1].match(/\bviewBox=["']([^"']+)["']/i)?.[1] ?? "0 0 24 24",
  };
}

/** Two 32-bit FNV-1a passes: the same in the server and the browser, with no async crypto. */
function hash(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x050c5d1f;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x01000193) ^ (second >>> 15);
  }
  return (first >>> 0).toString(36) + (second >>> 0).toString(36);
}

const TAG =
  /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[A-Za-z_:][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;

/**
 * Whether markup is well-formed XML made of elements, quoted attributes, text, and XML's own
 * entities. A sprite is an XML document, where one malformed icon would hide every icon; HTML
 * forgives what XML does not (an unquoted attribute, `&nbsp;`, an unclosed tag). An icon that is
 * not well-formed stays inline.
 */
function isWellFormedMarkup(markup: string): boolean {
  const open: string[] = [];
  let index = 0;
  while (index < markup.length) {
    const next = markup.indexOf("<", index);
    const text = markup.slice(index, next === -1 ? markup.length : next);
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(text) || text.includes(">")) {
      return false;
    }
    if (next === -1) break;
    TAG.lastIndex = next;
    const tag = TAG.exec(markup);
    if (!tag) return false;
    const [, closing, name, attributes, selfClosing] = tag;
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(attributes!)) return false;
    if (closing) {
      if (attributes || selfClosing || open.pop() !== name) return false;
    } else if (!selfClosing) {
      open.push(name!);
    }
    index = TAG.lastIndex;
  }
  return open.length === 0;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export interface FarmDocsIconSprite {
  /** The sprite's URL path. */
  path: string;
  /** The sprite document. */
  svg: string;
  /** The `<use>` reference for each icon name the sprite holds. */
  hrefs: ReadonlyMap<string, string>;
}

const sprites = new WeakMap<object, FarmDocsIconSprite | null>();

/** The sprite for a config's string icons, or null when they stay inline. */
export function getFarmDocsIconSprite(icons: unknown): FarmDocsIconSprite | null {
  if (!icons || typeof icons !== "object") return null;
  const cached = sprites.get(icons);
  if (cached !== undefined) return cached;

  const symbols = new Map<string, string>();
  const ids = new Map<string, string>();
  let markupLength = 0;
  for (const [name, value] of Object.entries(icons)) {
    const icon = parseConfiguredIcon(value);
    if (
      !icon ||
      !isWellFormedMarkup(icon.inner) ||
      !isWellFormedMarkup(`<x a="${icon.viewBox}"/>`)
    ) {
      continue;
    }
    markupLength += icon.inner.length;
    // An id from the icon itself, so the same icon under two names is one symbol.
    const id = `i${hash(`${icon.viewBox}\n${icon.inner}`)}`;
    symbols.set(
      id,
      `<symbol id="${id}" viewBox="${escapeAttribute(icon.viewBox)}">${icon.inner}</symbol>`,
    );
    ids.set(name, id);
  }

  let sprite: FarmDocsIconSprite | null = null;
  if (markupLength >= FARM_DOCS_ICON_SPRITE_MIN_MARKUP) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">${[...symbols.values()].join("")}</svg>`;
    const path = `${FARM_DOCS_ICON_SPRITE_PREFIX}${hash(svg)}.svg`;
    sprite = {
      path,
      svg,
      hrefs: new Map([...ids].map(([name, id]) => [name, `${path}#${id}`])),
    };
  }
  sprites.set(icons, sprite);
  return sprite;
}
