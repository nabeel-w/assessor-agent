import { describe, expect, test } from "bun:test";
import { AaErrorCode, AaErrorJson, aaError, EXIT_CODE, exitCodeFor } from "#src/errors.ts";

describe("exitCodeFor", () => {
  const groupExit: Record<string, number> = { USER: 1, SECURITY: 2, INTERNAL: 3 };

  test.each(AaErrorCode.options)("%s maps to the exit code of its group", (code) => {
    const group = code.slice(0, code.indexOf("_"));
    expect<number>(exitCodeFor(code)).toBe(groupExit[group] ?? Number.NaN);
  });

  test("covers the codes the CLI contract needs", () => {
    expect(exitCodeFor("USER_ENGAGEMENT_LOCKED")).toBe(EXIT_CODE.user);
    expect(exitCodeFor("SECURITY_HOSTED_PROVIDER_REFUSED")).toBe(EXIT_CODE.security);
    expect(exitCodeFor("INTERNAL_IO")).toBe(EXIT_CODE.internal);
    expect(EXIT_CODE.success).toBe(0);
  });
});

describe("AaErrorCode", () => {
  test("is a closed set", () => {
    expect(AaErrorCode.safeParse("USER_NOT_FOUND").success).toBe(true);
    expect(AaErrorCode.safeParse("USER_SOMETHING_ELSE").success).toBe(false);
  });
});

describe("aaError", () => {
  test("keeps the cause in memory but out of JSON", () => {
    const cause = new Error("CANARY-7f3a-EVIDENCE");
    const error = aaError("SECURITY_DECRYPT_FAILED", "Could not decrypt", cause);
    expect(error.cause).toBe(cause);
    const json = JSON.stringify(error);
    expect(json).not.toContain("CANARY");
    expect(AaErrorJson.parse(JSON.parse(json))).toEqual({
      code: "SECURITY_DECRYPT_FAILED",
      message: "Could not decrypt",
    });
  });

  test("has no cause property when none is given, and is frozen", () => {
    const error = aaError("USER_CONFLICT", "Already exists");
    expect("cause" in error).toBe(false);
    expect(Object.isFrozen(error)).toBe(true);
  });
});
