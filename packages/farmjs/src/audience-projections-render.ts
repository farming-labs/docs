import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { resolveDocsAudienceMdxContent } from "@farming-labs/docs";
import { digestDocsAudienceSource } from "./audience-projections.js";

/**
 * Projects every Markdown page under the directories that has audience tags, keyed by the
 * digest of the body the server reads (`readDocsContentFile` splits frontmatter the same way).
 */
export function renderDocsAudienceProjectionsBundle(contentDirs: readonly string[]): string {
  const projections: Record<string, [human: string, agent: string]> = {};
  const visited = new Set<string>();

  function visit(dir: string) {
    let realDir: string;
    try {
      realDir = fs.realpathSync(dir);
    } catch {
      return;
    }
    if (visited.has(realDir)) return;
    visited.add(realDir);
    for (const entry of fs.readdirSync(realDir, { withFileTypes: true })) {
      const full = path.join(realDir, entry.name);
      const isDirectory = entry.isSymbolicLink()
        ? fs.statSync(full, { throwIfNoEntry: false })?.isDirectory()
        : entry.isDirectory();
      if (isDirectory) {
        if (entry.name !== "node_modules") visit(full);
        continue;
      }
      if (!entry.name.endsWith(".md") && !entry.name.endsWith(".mdx")) continue;
      const { content } = matter(fs.readFileSync(full, "utf-8"));
      const human = resolveDocsAudienceMdxContent(content, "human");
      const agent = resolveDocsAudienceMdxContent(content, "agent");
      if (human === content && agent === content) continue;
      projections[digestDocsAudienceSource(content)] = [human, agent];
    }
  }

  for (const dir of contentDirs) visit(dir);
  const literal = JSON.stringify(JSON.stringify(projections))
    .replaceAll(" ", "\\u2028")
    .replaceAll(" ", "\\u2029");
  return `export const bundledAudienceProjections = ${literal};\n`;
}
