import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { rootProps } = vi.hoisted(() => ({ rootProps: vi.fn() }));

vi.mock("fumadocs-ui/provider/base", () => ({
  RootProvider: (props: { children?: React.ReactNode }) => {
    rootProps(props);
    return React.createElement(React.Fragment, null, props.children);
  },
}));

const { BrowserRootProvider } = await import("./browser.js");

function searchProps(search?: Record<string, unknown>) {
  rootProps.mockClear();
  renderToStaticMarkup(
    React.createElement(BrowserRootProvider, { search } as never, React.createElement("p")),
  );
  return rootProps.mock.calls[0]![0].search;
}

describe("BrowserRootProvider search", () => {
  it("loads the default search dialog when search first opens, not with the page", () => {
    expect(searchProps()).toMatchObject({ preload: false, options: { api: "/api/docs" } });
  });

  it("keeps a preload the app asks for", () => {
    expect(searchProps({ preload: true })).toMatchObject({ preload: true });
  });
});
