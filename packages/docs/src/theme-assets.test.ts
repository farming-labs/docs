import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("built-in theme assets", () => {
  it("keeps the public Shadcn Docs preview synchronized with the shared theme CSS", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../styles/themes/shadcn.css", import.meta.url)),
      "utf8",
    );
    const preview = readFileSync(
      fileURLToPath(new URL("../../../website/public/themes/shadcn.css", import.meta.url)),
      "utf8",
    );

    expect(preview).toBe(source);
  });

  it("styles the framework-neutral document class contract", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../styles/themes/shadcn.css", import.meta.url)),
      "utf8",
    );

    expect(source).toContain(".fd-page-body");
    expect(source).toContain(".fd-docs-content");
  });

  it("keeps Shadcn search shortcuts and page navigation on bordered control surfaces", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../styles/themes/shadcn.css", import.meta.url)),
      "utf8",
    );

    expect(source).toContain(".fd-sidebar-search-kbd");
    expect(source).toContain("margin-inline-start: auto !important");
    expect(source).toContain(".fd-page-nav-card:focus-visible");
    expect(source).toContain("border: 1px solid var(--fd-shadcn-soft-border) !important");
  });

  it("leaves inline code inside not-prose to the component that renders it", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../styles/themes/shadcn.css", import.meta.url)),
      "utf8",
    );
    // Every rule that styles inline code, by its selector list.
    const inlineCodeSelectors = [...source.matchAll(/([^{}]+)\{[^{}]*\}/g)]
      .map(([, prelude]) => prelude.replace(/\/\*[\s\S]*?\*\//g, "").trim())
      .filter((prelude) => prelude.includes(":not(pre) > code"))
      .flatMap((prelude) => prelude.split(/,\s*(?![^(]*\))/));

    expect(inlineCodeSelectors.length).toBeGreaterThan(0);
    for (const selector of inlineCodeSelectors) {
      expect(selector).toContain(":not(:where(.not-prose, .not-prose *))");
    }
  });
});
