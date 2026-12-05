import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { BrowserDocsLayout } from "@farming-labs/theme/browser";
import { describe, expect, it } from "vitest";
import { FarmDocsPageRenderer } from "./page.js";
import { createDocsServer } from "./server.js";
import { hasUnserializableValues, restoreUnserializableValues } from "./config-values.js";

function findElement(node: ReactNode, type: unknown): ReactElement<any> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  if (node.type === type) return node as ReactElement<any>;
  return findElement((node.props as { children?: ReactNode }).children, type);
}

describe("FarmDocsPageRenderer", () => {
  it("passes previous and next pages to the layout's page navigation", () => {
    const previousPage = { name: "Installation", url: "/docs/installation" };
    const nextPage = { name: "Default", url: "/docs/themes/default" };
    const tree = FarmDocsPageRenderer({
      config: { entry: "docs" } as any,
      data: {
        url: "/docs/themes",
        tree: { name: "Docs", children: [] },
        previousPage,
        nextPage,
      } as any,
      Content: () => null,
    });

    const layout = findElement(tree, BrowserDocsLayout);

    // The layout renders them as .fd-page-nav below the Edit on GitHub row instead of the
    // fumadocs footer, which sat flush against that row.
    expect(layout).toBeDefined();
    expect(layout?.props.previousPage).toEqual(previousPage);
    expect(layout?.props.nextPage).toEqual(nextPage);
  });
});

describe("FarmDocsPageRenderer generated page titles", () => {
  const generatedTitleTheme = { name: "assistant-ui", ui: { page: { generatedTitle: true } } };

  async function render(theme: unknown, body: string) {
    const config = {
      entry: "docs",
      theme,
      _preloadedContent: {
        "/docs/page.md": `---\ntitle: Introduction\ndescription: Build a Farm application.\n---\n\n${body}`,
      },
    } as any;
    const data = await createDocsServer(config).load({ pathname: "/docs" });
    const Content = () =>
      body.startsWith("# ")
        ? createElement("h1", null, body.slice(2))
        : createElement("p", null, "Farm documentation content.");
    return renderToString(createElement(FarmDocsPageRenderer, { config, data, Content }));
  }

  it("renders the frontmatter title and description when the theme enables it", async () => {
    const html = await render(generatedTitleTheme, "Farm documentation content.");

    expect(html).toContain(
      '<div class="fd-generated-page-header not-prose"><h1 class="fd-page-title">Introduction</h1><p class="fd-page-description">Build a Farm application.</p></div>',
    );
  });

  it("renders no generated title when the theme does not enable it", async () => {
    const html = await render({ name: "ledger" }, "Farm documentation content.");

    expect(html).not.toContain("fd-generated-page-header");
    expect(html).not.toContain('<h1 class="fd-page-title">');
  });

  it("does not repeat a title the page body authors", async () => {
    const html = await render(generatedTitleTheme, "# Introduction");

    expect(html).not.toContain("fd-generated-page-header");
    expect(html.match(/<h1\b/g)).toHaveLength(1);
  });
});

describe("FarmDocsPageRenderer top header", () => {
  async function render(header?: { placement: "top" }, skipLink?: boolean) {
    const config = {
      entry: "docs",
      nav: {
        title: "Acme",
        links: [{ label: "GitHub", href: "https://github.com/acme/acme", external: true }],
      },
      theme: { name: "assistant-ui", ui: { layout: { header, skipLink } } },
      _preloadedContent: { "/docs/page.md": "---\ntitle: Introduction\n---\n\n# Introduction" },
    } as any;
    const data = await createDocsServer(config).load({ pathname: "/docs" });
    const Content = () => createElement("h1", null, "Introduction");
    return renderToString(createElement(FarmDocsPageRenderer, { config, data, Content }));
  }

  it("renders the theme's top header with the nav links ahead of the layout", async () => {
    const html = await render({ placement: "top" });

    expect(html).toContain('<header class="fd-top-header" data-fd-theme="assistant-ui">');
    expect(html.indexOf("fd-top-header")).toBeLessThan(html.indexOf('id="nd-docs-layout"'));
    expect(html).toMatch(
      /<a href="https:\/\/github\.com\/acme\/acme" rel="noreferrer noopener" target="_blank"[^>]*>GitHub<\/a>/,
    );
    expect(html).toMatch(/id="nd-docs-layout"[^>]*data-fd-header="top"/);
  });

  it("makes the skip link the first focusable element", async () => {
    const html = await render({ placement: "top" }, true);

    expect(html.match(/<(a|button)\b[^>]*>/)?.[0]).toBe('<a class="fd-skip-link" href="#nd-page">');
  });

  it("keeps the sidebar chrome when the theme does not place the header on top", async () => {
    const html = await render();

    expect(html).not.toContain("fd-top-header");
    expect(html).not.toContain("fd-skip-link");
    expect(html).toMatch(/id="nd-docs-layout"[^>]*data-fd-theme="assistant-ui"/);
  });
});

describe("FarmDocsPageRenderer content footer", () => {
  it("renders a footer element that the browser restores from the config module", async () => {
    const footer = createElement("p", null, "MIT License");
    const config = {
      entry: "docs",
      footer,
      _preloadedContent: { "/docs/page.md": "---\ntitle: Introduction\n---\n\nBody." },
    } as any;
    const data = await createDocsServer(config).load({ pathname: "/docs" });
    // The browser receives the config as JSON, which drops the element, and restores it.
    const serverCopy = JSON.parse(JSON.stringify({ entry: "docs", footer }));
    expect(hasUnserializableValues({ footer })).toBe(true);
    const browserConfig = restoreUnserializableValues(serverCopy, config) as any;
    const render = (pageConfig: unknown) =>
      renderToString(
        createElement(FarmDocsPageRenderer, {
          config: pageConfig as any,
          data,
          Content: () => createElement("p", null, "Body."),
        }),
      );

    const serverHtml = render(config);
    expect(serverHtml).toContain(
      '<footer class="fd-page-content-footer not-prose"><p>MIT License</p></footer>',
    );
    expect(render(browserConfig)).toBe(serverHtml);
  });
});

describe("FarmDocsPageRenderer configured icons", () => {
  const big = (index: number) => `<path d="M${index} 0${" L1 1".repeat(500)}"></path>`;

  async function render(icons: Record<string, string>) {
    const config = {
      entry: "docs",
      icons,
      _preloadedContent: {
        "/docs/page.md": "---\ntitle: Introduction\nicon: book\n---\n\n# Introduction",
        "/docs/guide/page.md": "---\ntitle: Guide\nicon: guide\n---\n\n# Guide",
      },
    } as any;
    const data = await createDocsServer(config).load({ pathname: "/docs" });
    const Content = () => createElement("h1", null, "Introduction");
    return renderToString(createElement(FarmDocsPageRenderer, { config, data, Content }));
  }

  it("references many icons from one sprite instead of repeating their markup", async () => {
    const html = await render({ book: big(1), guide: big(2) });

    expect(html).toMatch(/<use href="\/__farm_docs\/icons\/[a-z0-9]+\.svg#i[a-z0-9]+"><\/use>/);
    expect(html).not.toContain(big(2));
  });

  it("keeps a few icons inline", async () => {
    const html = await render({ book: '<path d="M1 1"></path>', guide: '<path d="M2 2"></path>' });

    expect(html).toContain('<path d="M2 2"></path>');
    expect(html).not.toContain("<use ");
  });
});
