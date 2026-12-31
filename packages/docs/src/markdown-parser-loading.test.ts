import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

it("loads the published MDX parser only when audience markup needs it on synchronous ESM hosts", () => {
  const entry = new URL("../dist/index.mjs", import.meta.url);
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
        import { Session } from "node:inspector";
        const session = new Session();
        session.connect();
        let loaded = false;
        session.on("Debugger.scriptParsed", ({ params }) => {
          if (params.url.endsWith("/remark-mdx/index.js")) loaded = true;
        });
        session.post("Debugger.enable");
        const { resolveDocsAudienceMdxContent: project } = await import(process.argv[1]);
        const plain = project("# Guide", "human");
        const eager = loaded;
        const source = "{ok && <Agent>hidden</Agent>}";
        const human = project(source, "human");
        const agent = project(source, "agent");
        session.disconnect();
        console.log(JSON.stringify({ plain, eager, loaded, human, agent }));
      `,
      entry.href,
    ],
    { encoding: "utf8" },
  );
  expect(JSON.parse(output)).toEqual({
    plain: "# Guide",
    eager: !process.features.require_module,
    loaded: true,
    human: "{ok && null}",
    agent: "{ok && <>hidden</>}",
  });
});
