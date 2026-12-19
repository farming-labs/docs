import { createHash } from "node:crypto";
import { resolveDocsAudienceMdxContent } from "@farming-labs/docs";
import { bundledAudienceProjections } from "./audience-projections-bundle.js";

type DocsContentAudience = Parameters<typeof resolveDocsAudienceMdxContent>[1];
type AudienceProjections = ReadonlyMap<string, readonly [human: string, agent: string]>;

/** Keys a page body in the build's snapshot. */
export function digestDocsAudienceSource(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

/**
 * Parses a snapshot of `{ [digest]: [human, agent] }`. A malformed one projects nothing, so
 * every page falls back to the runtime projection.
 */
export function parseDocsAudienceProjections(json: string | undefined): AudienceProjections {
  if (!json) return new Map();
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return new Map(
      Object.entries(parsed).filter(
        (entry): entry is [string, [string, string]] =>
          Array.isArray(entry[1]) &&
          entry[1].length === 2 &&
          typeof entry[1][0] === "string" &&
          typeof entry[1][1] === "string",
      ),
    );
  } catch {
    return new Map();
  }
}

let snapshot: AudienceProjections | undefined;
let lastDigest: { content: string; digest: string } | undefined;

/**
 * A page body's human or agent projection. Resolving `<Agent>`, `<Human>` and `<Audience>`
 * parses the MDX, which costs seconds when a new server instance reads every page, so a
 * production build projects the pages ahead of time. A body the build did not see, or saw with
 * other content, is projected here as before.
 */
export function projectDocsAudienceContent(content: string, audience: DocsContentAudience): string {
  snapshot ??= parseDocsAudienceProjections(bundledAudienceProjections);
  if (snapshot.size > 0) {
    // A page's human and agent projections are read one after the other.
    if (lastDigest?.content !== content) {
      lastDigest = { content, digest: digestDocsAudienceSource(content) };
    }
    const projected = snapshot.get(lastDigest.digest);
    if (projected) return audience === "agent" ? projected[1] : projected[0];
  }
  return resolveDocsAudienceMdxContent(content, audience);
}
