"use client";

import { createContext, useContext, type Context, type ReactNode } from "react";

/** Where an MDX pipeline placed a title slot, relative to the page's own h1. */
export type DocsTitleSlotPosition = "title" | "description";

interface DocsTitleSlotValue {
  position: DocsTitleSlotPosition;
  content: ReactNode;
}

// The layout provides this context and the page's Markdown reads it, and the two can import
// the theme under different names (an app may alias the layout's module), which a dev server
// can load as two module instances. One context per realm keeps them talking to each other.
const CONTEXT_KEY = Symbol.for("@farming-labs/theme/title-slot-context");
const contextRegistry = globalThis as typeof globalThis & {
  [CONTEXT_KEY]?: Context<DocsTitleSlotValue | null>;
};

export const DocsTitleSlotContext = (contextRegistry[CONTEXT_KEY] ??=
  createContext<DocsTitleSlotValue | null>(null));

/**
 * Renders the page description and below-title block where the MDX pipeline
 * placed it: right after the page's h1, or after the description paragraph when
 * the body already starts with it. The page renders it on the server, so the
 * block no longer waits for hydration to be moved under the title.
 */
export function DocsTitleSlot({ position }: { position?: DocsTitleSlotPosition }) {
  const value = useContext(DocsTitleSlotContext);
  if (!value || value.position !== position) return null;

  return (
    <div className="fd-title-decorations-host" data-fd-title-slot="">
      {value.content}
    </div>
  );
}
