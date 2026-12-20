// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import type { DocsConfig } from "@farming-labs/docs";
import { BrowserDocsLayout, BrowserRootProvider } from "./browser.js";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
// jsdom has no matchMedia or layout observers, which the theme provider and TOC use.
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
globalThis.IntersectionObserver ??= NoopObserver as unknown as typeof IntersectionObserver;
globalThis.ResizeObserver ??= NoopObserver as unknown as typeof ResizeObserver;
window.matchMedia ??= ((media: string) => ({
  matches: false,
  media,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent: () => false,
})) as typeof window.matchMedia;

const config = {
  entry: "docs",
  icons: { rocket: React.createElement("svg", { "data-icon": "rocket" }) },
} as unknown as DocsConfig;

// A new object on every call, like the page data a browser adapter fetches for each page.
function pageTree(extraPage = false) {
  return {
    name: "Docs",
    children: [
      {
        type: "folder" as const,
        name: "Guides",
        children: [
          { type: "page" as const, name: "Install", url: "/docs/install", icon: "rocket" },
          { type: "page" as const, name: "Routing", url: "/docs/routing" },
          ...(extraPage ? [{ type: "page" as const, name: "Layouts", url: "/docs/layouts" }] : []),
        ],
      },
    ],
  };
}

let root: Root | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

async function renderLayout(tree: ReturnType<typeof pageTree>) {
  await act(async () => {
    root!.render(
      React.createElement(
        BrowserRootProvider,
        { initialPathname: window.location.pathname },
        React.createElement(BrowserDocsLayout, {
          config,
          tree,
          children: React.createElement("p", null, "page"),
        }),
      ),
    );
  });
}

async function navigate(pathname: string, tree: ReturnType<typeof pageTree>) {
  // Adapters update history before they render the next page's data.
  await act(async () => window.history.pushState(null, "", pathname));
  await renderLayout(tree);
}

it("keeps the sidebar mounted across navigations that pass an equal tree", async () => {
  window.history.replaceState(null, "", "/docs/install");
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await renderLayout(pageTree());

  const link = host.querySelector('a[href="/docs/routing"]');
  const icon = host.querySelector('[data-icon="rocket"]');
  expect(link).not.toBeNull();
  expect(icon).not.toBeNull();

  await navigate("/docs/routing", pageTree());
  await navigate("/docs/install", pageTree());

  expect(host.querySelector('a[href="/docs/routing"]')).toBe(link);
  expect(host.querySelector('[data-icon="rocket"]')).toBe(icon);
});

it("shows a tree whose content changed", async () => {
  window.history.replaceState(null, "", "/docs/install");
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await renderLayout(pageTree());
  expect(host.querySelector('a[href="/docs/layouts"]')).toBeNull();

  await navigate("/docs/routing", pageTree(true));

  expect(host.querySelector('a[href="/docs/layouts"]')).not.toBeNull();
});
