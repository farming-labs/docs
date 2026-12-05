"use client";

import { lazy, Suspense, type ComponentProps, type ComponentType } from "react";
import type { DocsFeedback as DocsFeedbackComponent } from "./docs-feedback.js";
import type { LocaleThemeControl as LocaleThemeControlComponent } from "./locale-theme-control.js";
import type { SidebarSearchWithAI as SidebarSearchWithAIComponent } from "./sidebar-search-ai.js";

// Layout components a docs site renders only when it enables them: page feedback, the locale
// control, and AI search in the sidebar. Each loads with its first render, so a site that never
// renders one never downloads it. The adapters' server renders wait for them, and in the browser
// each boundary keeps the server's HTML until its code arrives. Markdown components stay eager:
// a page's Markdown is also rendered to a string synchronously, which would not wait.
function lazyComponent<T extends ComponentType<any>>(load: () => Promise<T>): T {
  const Lazy = lazy(() => load().then((component) => ({ default: component })));
  function LazyComponent(props: ComponentProps<T>) {
    return (
      <Suspense fallback={null}>
        <Lazy {...props} />
      </Suspense>
    );
  }
  return LazyComponent as unknown as T;
}

export const DocsFeedback = lazyComponent<typeof DocsFeedbackComponent>(() =>
  import("./docs-feedback.js").then((module) => module.DocsFeedback),
);

export const LocaleThemeControl = lazyComponent<typeof LocaleThemeControlComponent>(() =>
  import("./locale-theme-control.js").then((module) => module.LocaleThemeControl),
);

export const SidebarSearchWithAI = lazyComponent<typeof SidebarSearchWithAIComponent>(() =>
  import("./sidebar-search-ai.js").then((module) => module.SidebarSearchWithAI),
);
