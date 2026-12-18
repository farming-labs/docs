/** Public route. The source entry can still be "docs" when this is the site root. */
export function farmDocsPath(config: { entry?: unknown; docsPath?: unknown }): string {
  const value =
    typeof config.docsPath === "string" ? config.docsPath : String(config.entry ?? "docs");
  return `/${value.trim().replace(/^\/+|\/+$/g, "")}`;
}

export function farmDocsLink(entry: string, slug: string): string {
  const prefix = entry ? `/${entry}` : "";
  return slug ? `${prefix}/${slug}` : prefix || "/";
}

/** Escape only filesystem slugs. Configured links can already contain queries and fragments. */
export function farmDocsPageUrl(entry: string, slug: string): string {
  return farmDocsLink(entry, slug.split("/").map(encodeURIComponent).join("/"));
}

/** Match source filenames without interpreting a segment as a new path. */
export function farmDocsSourceSlug(slug: string): string | null {
  if (!slug.includes("%")) return slug;
  const parts = slug.split("/");
  for (let i = 0; i < parts.length; i++) {
    let name: string;
    try {
      name = decodeURIComponent(parts[i]);
    } catch {
      return null;
    }
    if (
      name === "." ||
      name === ".." ||
      name.includes("/") ||
      name.includes("\\") ||
      name.includes("\0")
    )
      return null;
    parts[i] = name;
  }
  return parts.join("/");
}
