import { createElement, type ComponentType, type ReactNode } from "react";
import type { DocsConfig, FeedbackConfig } from "@farming-labs/docs";
import { DocsClientHooks } from "@farming-labs/theme/client-hooks";
import {
  BrowserDocsLayout,
  BrowserRootProvider,
  type BrowserNavigationAdapter,
} from "@farming-labs/theme/browser";
import { getMDXComponents, type GetMDXComponentsOptions } from "@farming-labs/theme/mdx";
import type { FarmDocsPageData } from "./server.js";
import { getFarmDocsIconSprite, parseConfiguredIcon } from "./icon-sprite.js";
import { themeOptionsFromConfig } from "./theme.js";

function renderConfiguredIcon(value: unknown, spriteHref: string | undefined): ReactNode {
  const icon = parseConfiguredIcon(value);
  if (!icon) return typeof value === "string" ? undefined : (value as ReactNode);

  return createElement(
    "svg",
    {
      "aria-hidden": "true",
      focusable: "false",
      viewBox: icon.viewBox,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      ...(spriteHref ? {} : { dangerouslySetInnerHTML: { __html: icon.inner } }),
    },
    spriteHref ? createElement("use", { href: spriteHref }) : undefined,
  );
}

function withRenderableIcons(config: DocsConfig): DocsConfig {
  if (!config.icons || typeof config.icons !== "object") return config;
  const sprite = getFarmDocsIconSprite(config.icons);
  return {
    ...config,
    icons: Object.fromEntries(
      Object.entries(config.icons).map(([name, value]) => [
        name,
        renderConfiguredIcon(value, sprite?.hrefs.get(name)),
      ]),
    ),
  };
}

export interface FarmDocsPageRendererProps {
  config: DocsConfig;
  data: FarmDocsPageData;
  Content?: ComponentType<any> | null;
  navigation?: BrowserNavigationAdapter;
}

/** The components a page's compiled Markdown renders with, from the docs config. */
export function getFarmDocsMDXComponents(config: DocsConfig): ReturnType<typeof getMDXComponents> {
  const resolvedConfig = withRenderableIcons(config);
  const promptOpenDocsProviders =
    resolvedConfig.pageActions?.openDocs && typeof resolvedConfig.pageActions.openDocs === "object"
      ? (resolvedConfig.pageActions.openDocs
          .providers as GetMDXComponentsOptions["openDocsProviders"])
      : undefined;
  return getMDXComponents(resolvedConfig.components as Record<string, unknown>, {
    onCopyClick: resolvedConfig.onCopyClick,
    theme: resolvedConfig.theme,
    icons: resolvedConfig.icons as GetMDXComponentsOptions["icons"],
    openDocsProviders: promptOpenDocsProviders,
  });
}

/** Renderer shared by Vite-loaded pages and build-time edge snapshots. */
export function FarmDocsPageRenderer({
  config,
  data,
  Content,
  navigation,
}: FarmDocsPageRendererProps) {
  const resolvedConfig = withRenderableIcons(config);
  const themeOptions = themeOptionsFromConfig(config);

  if (!Content) {
    return (
      <BrowserRootProvider initialPathname={data.url} navigation={navigation} theme={themeOptions}>
        <BrowserDocsLayout
          config={resolvedConfig}
          tree={data.tree}
          locale={data.locale}
          telemetryFramework="farmjs"
        >
          <article style={{ padding: "2rem" }}>
            <h1>Page module missing</h1>
            <p>Expected a compiled MDX module at `{data.sourcePath}`.</p>
          </article>
        </BrowserDocsLayout>
      </BrowserRootProvider>
    );
  }

  return (
    <BrowserRootProvider initialPathname={data.url} navigation={navigation} theme={themeOptions}>
      <DocsClientHooks
        onCopyClick={resolvedConfig.onCopyClick}
        analytics={resolvedConfig.analytics}
        onFeedback={
          typeof resolvedConfig.feedback === "object"
            ? (resolvedConfig.feedback as FeedbackConfig).onFeedback
            : undefined
        }
        onAIFeedback={
          resolvedConfig.ai?.feedback && typeof resolvedConfig.ai.feedback === "object"
            ? resolvedConfig.ai.feedback.onFeedback
            : undefined
        }
        onAIActions={resolvedConfig.ai?.onActions}
      />
      <BrowserDocsLayout
        config={resolvedConfig}
        tree={data.tree}
        locale={data.locale}
        telemetryFramework="farmjs"
        generatedTitle={data.generatedTitle}
        description={data.descriptionInBody ? undefined : data.description}
        descriptionInBody={data.descriptionInBody}
        titleSlot
        readingTime={data.readingTime}
        lastModified={data.lastModified}
        previousPage={data.previousPage}
        nextPage={data.nextPage}
        structuredData={data.structuredData}
        editOnGithubUrl={data.editOnGithub}
      >
        <Content components={getFarmDocsMDXComponents(config)} />
      </BrowserDocsLayout>
    </BrowserRootProvider>
  );
}
