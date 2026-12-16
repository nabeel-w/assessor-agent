import { expect, test } from "bun:test";

const PROBE = Bun.resolveSync("./support/offline-probe.ts", import.meta.dir);

const probe = () => {
  const run = Bun.spawnSync([process.execPath, PROBE], { stderr: "inherit" });
  return JSON.parse(new TextDecoder().decode(run.stdout));
};

test("refuseNetwork replaces every connection API with a refusal that neither assignment nor defineProperty undoes", () => {
  expect(probe()).toEqual({
    globals: ["refused", "refused", "refused", "refused"],
    bun: ["refused", "refused", "refused", "refused"],
    attempts: 8,
    restored: false,
  });
});
