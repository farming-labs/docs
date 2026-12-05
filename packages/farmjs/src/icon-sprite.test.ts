import { describe, expect, it } from "vitest";
import { FARM_DOCS_ICON_SPRITE_PREFIX, getFarmDocsIconSprite } from "./icon-sprite.js";

// Enough icon markup to go in a sprite.
const path = (index: number) => `<path d="M${index} 0${" L1 1".repeat(500)}"></path>`;

describe("Farm docs icon sprite", () => {
  it("keeps a few icons inline", () => {
    expect(getFarmDocsIconSprite({ book: '<path d="M0 0"/>' })).toBeNull();
    expect(getFarmDocsIconSprite(undefined)).toBeNull();
  });

  it("puts many icons in one sprite, with a reference for each name", () => {
    const icons = {
      book: `<svg viewBox="0 0 300 300">${path(1)}</svg>`,
      docs: path(2),
      // The same icon under another name is one symbol.
      alias: path(2),
    };
    const sprite = getFarmDocsIconSprite(icons)!;

    expect(sprite.path).toMatch(new RegExp(`^${FARM_DOCS_ICON_SPRITE_PREFIX}[a-z0-9]+\\.svg$`));
    expect(sprite.svg.match(/<symbol /g)).toHaveLength(2);
    expect(sprite.svg).toContain('viewBox="0 0 300 300"');
    expect(sprite.hrefs.get("docs")).toBe(sprite.hrefs.get("alias"));
    expect(sprite.hrefs.get("book")).toMatch(new RegExp(`^${sprite.path}#i[a-z0-9]+$`));
    const id = sprite.hrefs.get("book")!.split("#")[1];
    expect(sprite.svg).toContain(`<symbol id="${id}"`);
    // The same icons give the same sprite in the server and the browser.
    expect(getFarmDocsIconSprite({ ...icons })!.path).toBe(sprite.path);
    expect(getFarmDocsIconSprite({ ...icons, docs: path(3) })!.path).not.toBe(sprite.path);
  });

  it("leaves icons a sprite's XML would reject inline", () => {
    const sprite = getFarmDocsIconSprite({
      good: path(1),
      unquoted: `<path d=M0></path>${path(2)}`,
      entity: `<text>&nbsp;</text>${path(3)}`,
      unclosed: `<g>${path(4)}`,
      comment: `<!-- c -->${path(5)}`,
      escaped: `<text>&amp;&#38;</text>${path(6)}`,
    })!;

    expect([...sprite.hrefs.keys()]).toEqual(["good", "escaped"]);
  });
});
