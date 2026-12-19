import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import {
  normalizeDocsRelated,
  normalizePageAgentFrontmatter,
  normalizeDocsOkfTrustMetadataInput,
  resolveDocsPageAudience,
} from "@farming-labs/docs";
import { projectDocsAudienceContent } from "./audience-projections.js";
import { farmDocsPageUrl } from "./page-path.js";
import type { ContentPage } from "./content.js";

export interface DocsContentFile {
  path: string;
  slug: string;
  url: string;
  baseName: string;
  isIndex: boolean;
}

// A URL can have more than one source. Keep the full loader's depth-first file order
// so a single Markdown request picks the same file as search and recovery.
export function listDocsContentFiles(contentDir: string, entry: string): DocsContentFile[] {
  const files: DocsContentFile[] = [];

  function scan(dir: string, slugParts: string[]) {
    if (!fs.existsSync(dir)) return;
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const file of entries) {
      const name = file.name;
      const full = path.join(dir, name);
      const stat = file.isSymbolicLink() ? fs.statSync(full) : file;
      if (stat.isDirectory()) {
        scan(full, [...slugParts, name]);
        continue;
      }
      if (name === "agent.md" || (!name.endsWith(".md") && !name.endsWith(".mdx"))) continue;
      const baseName = name.replace(/\.(md|mdx)$/, "");
      const isIndex = baseName === "index" || baseName === "page";
      const slug = isIndex ? slugParts.join("/") : [...slugParts, baseName].join("/");
      const url = farmDocsPageUrl(entry, slug);
      files.push({ path: full, slug, url, baseName, isIndex });
    }
  }

  scan(contentDir, []);
  return files;
}

export function normalizeDocsFrontmatterLastmod(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  return undefined;
}

type LastModified = (sourcePath: string) => string | undefined;

export function readDocsContentFile(
  file: DocsContentFile,
  lastModified: LastModified,
): ContentPage {
  const { path: full, slug, url, baseName, isIndex } = file;
  const { data, content } = matter(fs.readFileSync(full, "utf-8"));
  const humanRawContent = projectDocsAudienceContent(content, "human");
  const pageAgentRawContent = projectDocsAudienceContent(content, "agent");
  const related = normalizeDocsRelated(data.related);
  const agentDoc = isIndex ? readAgentDoc(path.dirname(full), lastModified) : undefined;
  const title =
    (data.title as string) ??
    baseName.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());

  return {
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
    lastModified: lastModified(full),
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
  };
}

function readAgentDoc(dir: string, lastModified: LastModified) {
  const agentPath = path.join(dir, "agent.md");
  if (!fs.existsSync(agentPath)) return undefined;

  const raw = fs.readFileSync(agentPath, "utf-8");
  const { content } = matter(raw);
  const agentRawContent = projectDocsAudienceContent(content, "agent");
  const agentLastModified = lastModified(agentPath);
  return {
    agentContent: stripMarkdown(agentRawContent),
    agentRawContent,
    ...(agentLastModified ? { agentLastModified } : {}),
  };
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
