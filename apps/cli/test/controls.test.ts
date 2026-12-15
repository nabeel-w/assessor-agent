import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import type { Control } from "@aa/core";
import { renderControlsText } from "#src/controls/render.ts";

const MAIN = resolve(import.meta.dir, "..", "src", "main.ts");

async function runAa(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const child = Bun.spawn([process.execPath, MAIN, ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout, stderr };
}

const control = (ismId: string, revision: number): Control => ({
  ismId,
  revision,
  updated: "Jan-00",
  statement: "Synthetic statement.",
  guidance: "",
  applicability: ["P"],
  essentialEight: [],
  family: "Guidelines for Synthetic Hardening",
  topic: "Synthetic configuration",
});

describe("renderControlsText", () => {
  test("prints the release, the classification and one line per control", () => {
    const text = renderControlsText({
      ismVersion: "2000.06",
      classification: "P",
      controls: [control("ISM-9001", 1), control("ISM-9004", 3)],
    });
    expect(text).toBe(
      [
        "ISM 2000.06, classification P: 2 controls",
        "  ISM-9001  rev 1  Guidelines for Synthetic Hardening / Synthetic configuration",
        "  ISM-9004  rev 3  Guidelines for Synthetic Hardening / Synthetic configuration",
        "",
      ].join("\n"),
    );
  });
});

describe("aa controls list (end to end)", () => {
  test("with no ISM release bundled, it says so and exits 1", async () => {
    const { code, stdout, stderr } = await runAa(["controls", "list", "--class", "P"]);
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toBe("aa: No ISM release is bundled in this build (USER_NOT_FOUND)\n");
  });

  test("an unknown classification is a usage error", async () => {
    const { code, stderr } = await runAa(["controls", "list", "--class", "SECRETISH"]);
    expect(code).toBe(1);
    expect(stderr).toContain("Allowed choices are NC, OS, P, S, TS");
  });

  test("a malformed --ism version is a usage error", async () => {
    const { code, stderr } = await runAa(["controls", "list", "--class", "P", "--ism", "latest"]);
    expect(code).toBe(1);
    expect(stderr).toContain("expected YYYY.MM or YYYY.MM.DD");
  });

  test("--class is required", async () => {
    const { code, stderr } = await runAa(["controls", "list"]);
    expect(code).toBe(1);
    expect(stderr).toContain("--class");
  });
});
