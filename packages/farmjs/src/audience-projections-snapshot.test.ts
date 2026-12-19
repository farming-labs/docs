import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// A production build replaces the bundle module with the pages' projections. This snapshot
// holds deliberately different text, so a page served from it is told apart from one projected
// at request time.
const SNAPSHOT_BODY = "# Snapshot page\n\n<Agent>Agent steps.</Agent>\n";
vi.mock("./audience-projections-bundle.js", async () => {
  const { createHash } = await import("node:crypto");
  const digest = createHash("sha256").update(SNAPSHOT_BODY).digest("hex");
  return {
    bundledAudienceProjections: JSON.stringify({
      [digest]: ["Human text from the build.", "Agent text from the build."],
    }),
  };
});

const { listDocsContentFiles, readDocsContentFile } = await import("./content-files.js");

let rootDir: string;
beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "farm-docs-audience-snapshot-"));
});
afterEach(() => {
  fs.rmSync(rootDir, { recursive: true, force: true });
});

function read(name: string, content: string) {
  const file = path.join(rootDir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  const source = listDocsContentFiles(rootDir, "docs").find((entry) => entry.path === file)!;
  return readDocsContentFile(source, () => undefined);
}

it("serves a page the build projected from the snapshot", () => {
  const page = read("snapshot/page.mdx", `---\ntitle: Snapshot\n---\n${SNAPSHOT_BODY}`);
  expect(page.rawContent).toBe("Human text from the build.");
  expect(page.agentFallbackRawContent).toBe("Agent text from the build.");
});

it("projects a page whose body the build did not see", () => {
  const page = read("changed/page.mdx", "# Changed page\n\n<Agent>Changed agent steps.</Agent>\n");
  expect(page.rawContent).toBe("# Changed page");
  expect(page.agentFallbackRawContent).toContain("Changed agent steps.");
});
