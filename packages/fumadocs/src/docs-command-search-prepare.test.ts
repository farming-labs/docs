// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  load: vi.fn(),
  download: Promise.resolve(),
  finishDownload: () => {},
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

beforeEach(() => {
  // A fresh module graph per case, so each one starts with the dialog's code not yet loaded.
  vi.resetModules();
  navigation.load.mockClear();
  navigation.download = new Promise<void>((resolve) => {
    navigation.finishDownload = resolve;
  });
  // The dialog's module graph waits on this download, and counts each load.
  vi.doMock("fumadocs-core/framework", async (importOriginal) => {
    navigation.load();
    await navigation.download;
    return { ...(await importOriginal<object>()), useRouter: () => ({ push: vi.fn() }) };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([
  [
    "pointing at the search button",
    (button: HTMLButtonElement) => {
      button.dispatchEvent(new Event("pointerover", { bubbles: true }));
    },
  ],
  ["focusing the search button", (button: HTMLButtonElement) => button.focus()],
  [
    "holding the shortcut's modifier",
    () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Meta", bubbles: true }));
    },
  ],
])("loads the dialog on %s, so the first open shows no loading shell", async (_, signal) => {
  const { DocsCommandSearch } = await import("./docs-command-search.js");
  const host = document.createElement("div");
  const other = document.createElement("p");
  const trigger = document.createElement("button");
  other.textContent = "Routing";
  trigger.textContent = "Open Search";
  document.body.append(other, trigger, host);
  const root = createRoot(host);
  const readStorage = vi.spyOn(Storage.prototype, "getItem");
  const shells: Element[] = [];
  const observer = new MutationObserver(() => {
    shells.push(...document.querySelectorAll('[aria-busy="true"]'));
  });
  observer.observe(document.body, { childList: true, subtree: true });
  try {
    await act(async () => {
      root.render(React.createElement(DocsCommandSearch));
    });

    await act(async () => {
      other.dispatchEvent(new Event("pointerover", { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
    });
    expect(navigation.load).not.toHaveBeenCalled();

    await act(async () => signal(trigger));
    await vi.waitFor(() => expect(navigation.load).toHaveBeenCalledOnce());
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    navigation.finishDownload();
    // The closed dialog reads its recent searches once it has mounted.
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(readStorage).toHaveBeenCalledWith("fd:omni:recents");
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => trigger.click());
    expect(document.querySelector('[aria-label="Search documentation"]')).not.toBeNull();
    expect(shells).toEqual([]);
    expect(navigation.load).toHaveBeenCalledOnce();
  } finally {
    observer.disconnect();
    await act(async () => root.unmount());
    host.remove();
    trigger.remove();
    other.remove();
  }
});
