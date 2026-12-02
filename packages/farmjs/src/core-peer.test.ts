import { satisfies } from "semver";
import { expect, it } from "vitest";
import manifest from "../package.json";

it("accepts the supported Farm core releases during installation", () => {
  const corePeer = manifest.peerDependencies["@farm.js/core"];
  for (const version of ["0.1.0-beta.106", "0.1.87", "0.2.0"]) {
    expect(satisfies(version, corePeer), version).toBe(true);
  }
  expect(satisfies("0.1.0-beta.105", corePeer)).toBe(false);
});
