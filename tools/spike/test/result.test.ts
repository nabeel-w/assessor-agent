import { describe, expect, test } from "bun:test";
import { fromChecks, medianMs, runItem, type SpikeItem } from "#src/result.ts";

describe("runItem", () => {
  test("labels a result with item, platform, arch and mode", async () => {
    const item: SpikeItem = { name: "ok", run: async () => ({ status: "pass", detail: "fine" }) };
    const result = await runItem(item, "bun");
    expect(result).toMatchObject({ item: "ok", mode: "bun", status: "pass", detail: "fine" });
    expect(result.platform).toBe(process.platform);
    expect(result.arch).toBe(process.arch);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  test("turns a throw into a fail with the error code", async () => {
    const err = Object.assign(new Error("no keychain"), { code: "ERR_X" });
    const item: SpikeItem = { name: "throws", run: async () => Promise.reject(err) };
    expect(await runItem(item, "bun")).toMatchObject({
      status: "fail",
      detail: "threw: ERR_X: no keychain",
    });
  });

  test("turns a hang into a fail after the timeout", async () => {
    const item: SpikeItem = { name: "hangs", run: () => new Promise(() => {}) };
    expect(await runItem(item, "bun", 20)).toMatchObject({
      status: "fail",
      detail: "timed out after 20 ms",
    });
  });
});

describe("fromChecks", () => {
  test("passes when every check holds", () => {
    expect(fromChecks({ a: true, b: true }, "ctx")).toEqual({ status: "pass", detail: "ctx" });
  });

  test("names the failed checks", () => {
    expect(fromChecks({ a: false, b: true, c: false }, "ctx")).toEqual({
      status: "fail",
      detail: "ctx; failed checks: a, c",
    });
  });
});

describe("medianMs", () => {
  test("odd and even sample counts", () => {
    expect(medianMs([30, 10, 20])).toBe(20);
    expect(medianMs([10, 40, 20, 30])).toBe(25);
  });
});
