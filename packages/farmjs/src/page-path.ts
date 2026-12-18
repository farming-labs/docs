/** Public route. The source entry can still be "docs" when this is the site root. */
export function farmDocsPath(config: { entry?: unknown; docsPath?: unknown }): string {
  const value =
    typeof config.docsPath === "string" ? config.docsPath : String(config.entry ?? "docs");
  return `/${value.trim().replace(/^\/+|\/+$/g, "")}`;
}

export function farmDocsPageUrl(entry: string, slug: string): string {
  const prefix = entry ? `/${entry}` : "";
  return slug ? `${prefix}/${slug}` : prefix || "/";
}
