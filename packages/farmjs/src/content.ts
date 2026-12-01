/**
 * Content loading utilities for Farm.js docs.
 *
 * Scans the filesystem for `.md` / `.mdx` content files,
 * extracts frontmatter, and builds a navigation tree compatible
 * with @farming-labs/docs DocsConfig.
 */

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import {
  normalizeDocsRelated,
  normalizePageAgentFrontmatter,
  normalizeDocsOkfTrustMetadataInput,
  resolveDocsAudienceMdxContent,
  resolveDocsPageAudience,
  resolvePageSidebarFolderIndexBehavior,
  type OrderingItem,
  type PageAgentFrontmatter,
  type DocsOkfTrustMetadataInput,
  type ResolvedDocsRelatedLink,
  type SidebarFolderIndexBehavior,
} from "@farming-labs/docs";

export interface PageNode {
  type: "page";
  name: string;
  url: string;
  icon?: string;
  description?: string;
}

export interface FolderNode {
  type: "folder";
  name: string;
  icon?: string;
  defaultOpen?: boolean;
  index?: PageNode;
  folderIndexBehavior?: SidebarFolderIndexBehavior;
  children: NavNode[];
}

export type NavNode = PageNode | FolderNode;

export interface NavTree {
  name: string;
  children: NavNode[];
}

export interface ContentPage {
  slug: string;
  url: string;
  title: string;
  /** `"agent"` pages are left out of navigation, human search, and HTML routes. */
  audience?: "agent";
  description?: string;
  related?: ResolvedDocsRelatedLink[];
  agent?: PageAgentFrontmatter;
  okf?: DocsOkfTrustMetadataInput;
  icon?: string;
  sourcePath?: string;
  lastmod?: string;
  lastModified?: string;
  locale?: string;
  framework?: string;
  version?: string;
  tags?: string[];
  content: string;
  rawContent: string;
  agentContent?: string;
  agentRawContent?: string;
  agentLastModified?: string;
  agentFallbackContent?: string;
  agentFallbackRawContent?: string;
}

const FARM_DOCS_LAST_MODIFIED_MANIFEST = ".farm-docs-last-modified.json";

interface FarmDocsLastModifiedManifest {
  version: 1;
  pages: Record<string, string>;
  /**
   * Files Farm found in Git but could not date: their last change predates a shallow clone's
   * history. They have no date, rather than the build's checkout time or a deployment file time.
   */
  unknown: Set<string>;
}

function normalizeRelativeContentPath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\/+/, "");
}

export function readFarmDocsLastModifiedManifest(
  contentDir: string,
): FarmDocsLastModifiedManifest | null {
  const manifestPath = path.join(contentDir, FARM_DOCS_LAST_MODIFIED_MANIFEST);
  if (!fs.existsSync(manifestPath)) return null;

  try {
    const parsed = JSON.parse(
      fs.readFileSync(manifestPath, "utf-8"),
    ) as Partial<FarmDocsLastModifiedManifest>;
    if (parsed.version !== 1 || !parsed.pages || typeof parsed.pages !== "object") return null;

    return {
      version: 1,
      pages: Object.fromEntries(
        Object.entries(parsed.pages).filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === "string" && !Number.isNaN(new Date(entry[1]).getTime()),
        ),
      ),
      unknown: new Set(
        Array.isArray(parsed.unknown)
          ? parsed.unknown.filter((page): page is string => typeof page === "string")
          : [],
      ),
    };
  } catch {
    return null;
  }
}

export function resolveFarmDocsLastModified(
  contentDir: string,
  sourcePath: string,
  manifest: FarmDocsLastModifiedManifest | null,
): string | undefined {
  if (!manifest) return undefined;
  const relativePath = normalizeRelativeContentPath(path.relative(contentDir, sourcePath));
  return manifest.pages[relativePath];
}

/**
 * A content file's date: its Git date from Farm's manifest, none when Farm could not date it,
 * else its modification time (a file added since the last commit, or no manifest at all).
 * A deployed file's time says nothing about the page: Vercel stamps function files 2018-10-20.
 */
export function resolveFarmDocsSourceLastModified(
  contentDir: string,
  sourcePath: string,
  manifest: FarmDocsLastModifiedManifest | null,
): string | undefined {
  const dated = resolveFarmDocsLastModified(contentDir, sourcePath, manifest);
  if (dated) return dated;
  const relativePath = normalizeRelativeContentPath(path.relative(contentDir, sourcePath));
  if (manifest?.unknown.has(relativePath)) return undefined;
  return fs.statSync(sourcePath).mtime.toISOString();
}

export function normalizeDocsFrontmatterLastmod(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  return undefined;
}

export function loadDocsContent(contentDir: string, entry: string = "docs"): ContentPage[] {
  const pages: ContentPage[] = [];
  const absDir = path.resolve(contentDir);
  const lastModifiedManifest = readFarmDocsLastModifiedManifest(absDir);

  function scan(dir: string, slugParts: string[]) {
    if (!fs.existsSync(dir)) return;

    const entries = fs.readdirSync(dir).sort();
    for (const name of entries) {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);

      if (stat.isDirectory()) {
        scan(full, [...slugParts, name]);
        continue;
      }

      if (name === "agent.md") continue;
      if (!name.endsWith(".md") && !name.endsWith(".mdx")) continue;

      const raw = fs.readFileSync(full, "utf-8");
      const { data, content } = matter(raw);
      const humanRawContent = resolveDocsAudienceMdxContent(content, "human");
      const pageAgentRawContent = resolveDocsAudienceMdxContent(content, "agent");
      const related = normalizeDocsRelated(data.related);

      const baseName = name.replace(/\.(md|mdx)$/, "");
      const isIndex = baseName === "index" || baseName === "page";

      const slug = isIndex ? slugParts.join("/") : [...slugParts, baseName].join("/");
      const url = slug ? `/${entry}/${slug}` : `/${entry}`;
      const agentDoc = isIndex ? readAgentDoc(absDir, dir, lastModifiedManifest) : undefined;

      const title =
        (data.title as string) ??
        baseName.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());

      pages.push({
        slug,
        url,
        title,
        ...(resolveDocsPageAudience(data.audience) ? { audience: "agent" as const } : {}),
        description: data.description as string | undefined,
        ...(related.length > 0 ? { related } : {}),
        agent: normalizePageAgentFrontmatter(data.agent),
        okf: normalizeDocsOkfTrustMetadataInput(data.okf),
        icon: data.icon as string | undefined,
        sourcePath: full.replace(/\\/g, "/"),
        lastmod: normalizeDocsFrontmatterLastmod(data.lastmod),
        lastModified: resolveFarmDocsSourceLastModified(absDir, full, lastModifiedManifest),
        locale: typeof data.locale === "string" ? data.locale : undefined,
        framework: typeof data.framework === "string" ? data.framework : undefined,
        version: typeof data.version === "string" ? data.version : undefined,
        tags: Array.isArray(data.tags)
          ? data.tags.filter((tag): tag is string => typeof tag === "string")
          : undefined,
        content: stripMarkdown(humanRawContent),
        rawContent: humanRawContent,
        ...(pageAgentRawContent !== humanRawContent
          ? {
              agentFallbackContent: stripMarkdown(pageAgentRawContent),
              agentFallbackRawContent: pageAgentRawContent,
            }
          : {}),
        ...agentDoc,
      });
    }
  }

  scan(absDir, []);
  return pages;
}

function readAgentDoc(
  contentDir: string,
  dir: string,
  lastModifiedManifest: FarmDocsLastModifiedManifest | null,
) {
  const agentPath = path.join(dir, "agent.md");
  if (!fs.existsSync(agentPath)) return undefined;

  const raw = fs.readFileSync(agentPath, "utf-8");
  const { content } = matter(raw);
  const agentRawContent = resolveDocsAudienceMdxContent(content, "agent");
  const agentLastModified = resolveFarmDocsSourceLastModified(
    contentDir,
    agentPath,
    lastModifiedManifest,
  );
  return {
    agentContent: stripMarkdown(agentRawContent),
    agentRawContent,
    ...(agentLastModified ? { agentLastModified } : {}),
  };
}

export function loadDocsNavTree(
  contentDir: string,
  entry: string = "docs",
  ordering?: "alphabetical" | "numeric" | OrderingItem[],
): NavTree {
  const absDir = path.resolve(contentDir);
  const children: NavNode[] = [];
  // Numeric ordering and node construction need the same frontmatter. Reuse it
  // within this traversal only, so later loads still observe edits and deletions.
  const frontmatter = new Map<string, Record<string, unknown>>();
  const readFrontmatter: ReadNavFrontmatter = (filePath) => {
    const cached = frontmatter.get(filePath);
    if (cached) return cached;
    const { data } = matter(fs.readFileSync(filePath));
    frontmatter.set(filePath, data);
    return data;
  };

  const indexPath = findIndex(absDir);
  const rootData = indexPath ? readFrontmatter(indexPath) : undefined;
  // An agent-only root page has no human projection, so it has no sidebar entry.
  if (rootData && !resolveDocsPageAudience(rootData.audience)) {
    const data = rootData;
    children.push({
      type: "page",
      name: (data.title as string) ?? "Documentation",
      url: `/${entry}`,
      icon: data.icon as string | undefined,
    });
  }

  const rootSlugOrder = Array.isArray(ordering) ? ordering : undefined;
  children.push(...scanDir(absDir, [], entry, readFrontmatter, ordering, rootSlugOrder));
  return { name: "Docs", children };
}

type ReadNavFrontmatter = (filePath: string) => Record<string, unknown>;

function buildNavNode(
  dir: string,
  file: fs.Dirent,
  slugParts: string[],
  entry: string,
  readFrontmatter: ReadNavFrontmatter,
  ordering?: "alphabetical" | "numeric" | OrderingItem[],
  childSlugOrder?: OrderingItem[],
  knownStat?: fs.Stats | fs.Dirent,
): NavNode | null {
  const name = file.name;
  const full = path.join(dir, name);
  const stat = knownStat ?? (file.isSymbolicLink() ? fs.statSync(full) : file);

  if (stat.isFile()) {
    if (name === "agent.md" || (!name.endsWith(".md") && !name.endsWith(".mdx"))) return null;

    const baseName = name.replace(/\.(md|mdx)$/, "");
    if (baseName === "page" || baseName === "index") return null;

    const data = readFrontmatter(full);
    if (resolveDocsPageAudience(data.audience)) return null;
    const slug = [...slugParts, baseName].join("/");

    return {
      type: "page",
      name:
        (data.title as string) ??
        baseName.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase()),
      url: `/${entry}/${slug}`,
      icon: data.icon as string | undefined,
    };
  }

  if (!stat.isDirectory()) return null;

  const indexPath = findIndex(full);
  const data = indexPath ? readFrontmatter(indexPath) : {};
  const slug = [...slugParts, name];
  const url = `/${entry}/${slug.join("/")}`;
  const displayName =
    (data.title as string) ??
    name.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
  const icon = data.icon as string | undefined;
  // An agent-only index has no human projection: keep visible children under a plain folder.
  const hasIndex = Boolean(indexPath) && !resolveDocsPageAudience(data.audience);

  const children = scanDir(full, slug, entry, readFrontmatter, ordering, childSlugOrder);

  if (children.length > 0) {
    return {
      type: "folder",
      name: displayName,
      icon,
      ...(hasIndex ? { index: { type: "page" as const, name: displayName, url, icon } } : {}),
      folderIndexBehavior: resolvePageSidebarFolderIndexBehavior(data.sidebar),
      children,
    };
  }

  return hasIndex ? { type: "page", name: displayName, url, icon } : null;
}

function navEntrySlug(name: string): string {
  return name.replace(/\.(md|mdx)$/, "");
}

function scanDir(
  dir: string,
  slugParts: string[],
  entry: string,
  readFrontmatter: ReadNavFrontmatter,
  ordering?: "alphabetical" | "numeric" | OrderingItem[],
  slugOrder?: OrderingItem[],
): NavNode[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  if (slugOrder) {
    const nodes: NavNode[] = [];
    const slugMap = new Set(slugOrder.map((item) => item.slug));
    const entryBySlug = new Map<string, fs.Dirent>();
    for (const file of entries) {
      const slug = navEntrySlug(file.name);
      if (!entryBySlug.has(slug)) entryBySlug.set(slug, file);
    }

    for (const item of slugOrder) {
      const file = entryBySlug.get(item.slug);
      if (!file) continue;
      const node = buildNavNode(
        dir,
        file,
        slugParts,
        entry,
        readFrontmatter,
        ordering,
        item.children,
      );
      if (node) nodes.push(node);
    }

    for (const file of entries) {
      if (slugMap.has(navEntrySlug(file.name))) continue;
      const node = buildNavNode(dir, file, slugParts, entry, readFrontmatter, ordering);
      if (node) nodes.push(node);
    }

    return nodes;
  }

  if (ordering === "numeric") {
    const nodes: { order: number; name: string; node: NavNode }[] = [];

    for (const file of entries) {
      const full = path.join(dir, file.name);
      const stat = file.isSymbolicLink() ? fs.statSync(full) : file;
      const metadataPath = stat.isDirectory() ? findIndex(full) : full;
      const data =
        metadataPath && (metadataPath.endsWith(".md") || metadataPath.endsWith(".mdx"))
          ? readFrontmatter(metadataPath)
          : {};
      const order = typeof data.order === "number" ? data.order : Infinity;
      const node = buildNavNode(
        dir,
        file,
        slugParts,
        entry,
        readFrontmatter,
        ordering,
        undefined,
        stat,
      );
      if (node) nodes.push({ order, name: file.name, node });
    }

    nodes.sort((a, b) => {
      if (a.order === b.order) return a.name.localeCompare(b.name);
      return a.order - b.order;
    });

    return nodes.map((item) => item.node);
  }

  const nodes: NavNode[] = [];
  for (const file of entries) {
    const node = buildNavNode(dir, file, slugParts, entry, readFrontmatter, ordering);
    if (node) nodes.push(node);
  }
  return nodes;
}

function findIndex(dir: string): string | null {
  for (const name of ["page.md", "page.mdx", "index.md", "index.mdx"]) {
    const filePath = path.join(dir, name);
    if (fs.existsSync(filePath)) return filePath;
  }
  return null;
}

export function flattenNavTree(tree: NavTree): PageNode[] {
  const pages: PageNode[] = [];

  function walk(nodes: NavNode[]) {
    for (const node of nodes) {
      if (node.type === "page") {
        pages.push(node);
      } else if (node.type === "folder") {
        if (node.index) pages.push(node.index);
        walk(node.children);
      }
    }
  }

  walk(tree.children);
  return pages;
}

function stripMarkdown(content: string): string {
  return content
    .replace(/^(import|export)\s.*$/gm, "")
    .replace(/<[^>]+\/>/g, "")
    .replace(/<\/?[A-Z][^>]*>/g, "")
    .replace(/<\/?[a-z][^>]*>/g, "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*{1,3}|_{1,3})(.*?)\1/g, "$2")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^>\s+/gm, "")
    .replace(/^[-*_]{3,}\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
