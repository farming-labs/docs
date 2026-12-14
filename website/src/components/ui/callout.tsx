"use client";

import type { ReactNode } from "react";
import { Info, AlertTriangle, Lightbulb, MessageSquare, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export type CalloutType =
  | "note"
  | "info"
  | "warning"
  | "warn"
  | "tip"
  | "important"
  | "caution"
  | "error";

export interface CalloutProps {
  type?: CalloutType;
  title?: string;
  children: ReactNode;
  className?: string;
}

const typeToVariant = (type: CalloutType): "note" | "warning" | "tip" | "important" | "caution" => {
  switch (type) {
    case "info":
      return "note";
    case "warn":
      return "warning";
    case "error":
      return "caution";
    default:
      return type as "note" | "warning" | "tip" | "important" | "caution";
  }
};

const variantStyles = {
  note: {
    icon: Info,
    iconClass: "text-black/50 dark:text-white/50",
    titleClass: "text-black/70 dark:text-white/70",
    border:
      "border-black/10 dark:border-white/10 border-l-4 border-l-black/25 dark:border-l-white/25",
    bg: "bg-black/[0.03] dark:bg-white/[0.025]",
  },
  warning: {
    icon: AlertTriangle,
    iconClass: "text-black/55 dark:text-white/55",
    titleClass: "text-black/75 dark:text-white/75",
    border:
      "border-black/12 dark:border-white/12 border-l-4 border-l-black/35 dark:border-l-white/35",
    bg: "bg-black/[0.04] dark:bg-white/[0.035]",
  },
  tip: {
    icon: Lightbulb,
    iconClass: "text-black/50 dark:text-white/50",
    titleClass: "text-black/70 dark:text-white/70",
    border:
      "border-black/10 dark:border-white/10 border-l-4 border-l-black/30 dark:border-l-white/30",
    bg: "bg-black/[0.03] dark:bg-white/[0.025]",
  },
  important: {
    icon: MessageSquare,
    iconClass: "text-black/55 dark:text-white/55",
    titleClass: "text-black/75 dark:text-white/75",
    border:
      "border-black/12 dark:border-white/12 border-l-4 border-l-black/35 dark:border-l-white/35",
    bg: "bg-black/[0.04] dark:bg-white/[0.035]",
  },
  caution: {
    icon: AlertCircle,
    iconClass: "text-black/60 dark:text-white/60",
    titleClass: "text-black/80 dark:text-white/80",
    border:
      "border-black/15 dark:border-white/15 border-l-4 border-l-black/40 dark:border-l-white/40",
    bg: "bg-black/[0.05] dark:bg-white/[0.045]",
  },
} as const;

/**
 * Custom Callout for the docs website. Matches design system: borders, font-mono, subtle bg.
 * Compatible with MDX usage: <Callout type="info" title="...">...</Callout>
 */
export function Callout({ type = "note", title, children, className }: CalloutProps) {
  const variant = typeToVariant(type);
  const style = variantStyles[variant];
  const Icon = style.icon;

  return (
    <div
      role="note"
      className={cn(
        "callout-custom my-4 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 rounded-none border py-3 font-mono text-[9px]!",
        style.border,
        style.bg,
        className,
      )}
    >
      <Icon aria-hidden className={cn("mt-1 ml-4 size-3.5", style.iconClass)} strokeWidth={2} />
      {title && (
        <>
          <p
            className={cn(
              "m-0 pr-4 font-mono wrap-anywhere uppercase tracking-tight",
              style.titleClass,
            )}
          >
            {title}
          </p>
          <div aria-hidden className="col-span-full my-2 h-px bg-black/10 dark:bg-white/10" />
        </>
      )}
      <div className="col-start-2 pr-4 font-sans wrap-anywhere text-black/80 dark:text-white/80 [&>p]:my-0">
        {children}
      </div>
    </div>
  );
}
