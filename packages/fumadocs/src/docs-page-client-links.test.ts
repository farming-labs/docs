// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());

vi.mock("fumadocs-core/framework", () => ({
  usePathname: () => "/console/docs",
  useRouter: () => ({ push }),
}));

vi.mock("fumadocs-ui/layouts/docs/page", async () => {
  const ReactModule = await import("react");
  const Box = ({ children }: { children: React.ReactNode }) =>
    ReactModule.createElement("section", null, children);
  return { DocsPage: Box, DocsBody: Box, EditOnGitHub: Box };
});

import { DocsPageClient } from "./docs-page-client.js";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  push.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

/** Renders a link as Next.js's and Farm.js's do: a click goes to the href it was rendered with. */
async function renderLink(href: string, publicPath: string) {
  const followed: string[] = [];
  const onClick = (event: React.MouseEvent) => {
    if (!event.defaultPrevented) followed.push(href);
    event.preventDefault();
  };
  await act(async () => {
    root.render(
      React.createElement(DocsPageClient, {
        tocEnabled: false,
        breadcrumbEnabled: false,
        entry: "docs",
        publicPath,
        children: React.createElement("a", { href, onClick, id: "link" }, "Guide"),
      }),
    );
  });
  await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  const link = host.querySelector<HTMLAnchorElement>("#link")!;
  return { link, followed };
}

describe("DocsPageClient links in docs with a public path", () => {
  it("opens a link to the entry path at the public path it shows", async () => {
    const { link, followed } = await renderLink("/docs/guide#install", "/console/docs");
    expect(link.getAttribute("href")).toBe("/console/docs/guide#install");

    await act(async () => link.click());
    expect(push.mock.calls).toEqual([["/console/docs/guide#install"]]);
    expect(followed).toEqual([]);
  });

  it("leaves other links to their component", async () => {
    for (const [href, publicPath] of [
      ["/console/docs/guide", "/console/docs"],
      ["/pricing", "/console/docs"],
      ["/docs/guide", "/docs"],
    ]) {
      const { link, followed } = await renderLink(href, publicPath);
      await act(async () => link.click());
      expect(followed).toEqual([href]);
    }
    expect(push).not.toHaveBeenCalled();
  });
});
