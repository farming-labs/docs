"use client";

import { lazy, useCallback, useEffect, useState } from "react";
import { DeferredDialog } from "./deferred-dialog.js";
import { useWindowSearchParams } from "./client-location.js";
import { resolveClientLocale } from "./i18n.js";
import { emitClientAnalyticsEvent } from "./client-analytics.js";

const CommandSearchDialog = lazy(() =>
  import("./command-search-dialog.js").then((module) => ({ default: module.CommandSearchDialog })),
);

function findSearchButton(target: EventTarget | null): HTMLButtonElement | null {
  const button = target instanceof Element ? target.closest("button") : null;
  if (!button) return null;
  const text = button.textContent || "";
  const ariaLabel = (button.getAttribute("aria-label") || "").toLowerCase();
  const isSearchButton =
    (text.includes("Search") && (text.includes("⌘") || text.includes("K"))) ||
    ariaLabel.includes("search") ||
    text === "Open Search";
  return isSearchButton ? button : null;
}

/** Pointing at or focusing a search button, or holding the shortcut's modifier. */
function signalsSearchIntent(event: Event): boolean {
  if (event.type === "keydown") {
    const key = (event as KeyboardEvent).key;
    return key === "Meta" || key === "Control";
  }
  return findSearchButton(event.target) !== null;
}

const SEARCH_INTENT_EVENTS = ["pointerover", "focusin", "keydown"] as const;

export function DocsCommandSearch({
  api = "/api/docs",
  locale,
  analytics = false,
}: {
  api?: string;
  locale?: string;
  analytics?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const searchParams = useWindowSearchParams();
  const activeLocale = resolveClientLocale(searchParams, locale);

  const setOpenWithAnalytics = useCallback(
    (nextOpen: boolean, trigger: string) => {
      setOpen(nextOpen);
      if (!analytics) return;
      emitClientAnalyticsEvent({
        type: nextOpen ? "search_open" : "search_close",
        locale: activeLocale,
        properties: {
          trigger,
          mode: "command",
        },
      });
    },
    [activeLocale, analytics],
  );

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpenWithAnalytics(true, "keyboard");
      }
    }
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [setOpenWithAnalytics]);

  // Start loading the dialog as soon as someone heads for search, so the first open is the dialog
  // itself rather than a loading shell that is replaced a moment later.
  useEffect(() => {
    if (prepared) return;
    function handler(event: Event) {
      if (signalsSearchIntent(event)) setPrepared(true);
    }
    for (const type of SEARCH_INTENT_EVENTS) document.addEventListener(type, handler, true);
    return () => {
      for (const type of SEARCH_INTENT_EVENTS) document.removeEventListener(type, handler, true);
    };
  }, [prepared]);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (findSearchButton(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpenWithAnalytics(true, "button");
      }
    }
    document.addEventListener("click", handler, true);
    return () => document.removeEventListener("click", handler, true);
  }, [setOpenWithAnalytics]);

  return (
    <DeferredDialog open={open} prepare={prepared} onOpenChange={setOpenWithAnalytics}>
      <CommandSearchDialog
        api={api}
        locale={locale}
        analytics={analytics}
        open={open}
        setOpen={setOpen}
        setOpenWithAnalytics={setOpenWithAnalytics}
      />
    </DeferredDialog>
  );
}
