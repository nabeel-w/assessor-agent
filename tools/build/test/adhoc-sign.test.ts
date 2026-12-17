import { describe, expect, test } from "bun:test";
import { adhocSignCommand, adhocSignStep } from "#src/adhoc-sign.ts";
import { TARGETS } from "#src/targets.ts";

describe("ad-hoc re-sign of darwin-x64 dev builds (#77 item 4)", () => {
  test("re-signs a dev build of darwin-x64 on macOS, and reminds on other hosts", () => {
    expect(adhocSignStep("bun-darwin-x64", "dist", "darwin")).toBe("sign");
    expect(adhocSignStep("bun-darwin-x64", "dist", "linux")).toBe("remind");
    expect(adhocSignStep("bun-darwin-x64", "dist", "win32")).toBe("remind");
  });

  test("leaves every other target, and the release tool's builds, as compiled", () => {
    for (const target of [...TARGETS, "host" as const].filter((t) => t !== "bun-darwin-x64")) {
      expect(adhocSignStep(target, "dist", "darwin")).toBe("none");
    }
    expect(adhocSignStep("bun-darwin-x64", "dist/release", "darwin")).toBe("none");
    expect(adhocSignStep("bun-darwin-x64", "dist/reproduce/a", "linux")).toBe("none");
  });

  test("signs ad hoc, replacing the signature Bun's runtime came with", () => {
    expect(adhocSignCommand("dist/bun-darwin-x64/aa")).toEqual([
      "codesign",
      "--force",
      "--sign",
      "-",
      "dist/bun-darwin-x64/aa",
    ]);
  });
});
