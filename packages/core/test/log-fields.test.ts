import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  DEBUG_LOG_FIELDS,
  LOG_FAILED_LINE,
  LOG_FIELDS,
  LogEvent,
  logFieldSchema,
} from "#src/log-fields.ts";

describe("LogEvent", () => {
  test("is a closed set that rejects data-shaped names", () => {
    expect(LogEvent.safeParse("cli.start").success).toBe(true);
    for (const value of [
      "q3_payroll_export.xlsx",
      "correcthorsebatterystaple",
      "a3f9c0e1d2b4a5968778695a4b3c2d1e0f0e1d2c3b4a596877869a5b4c3d2e1f",
      "ingest.budget.xlsx",
      "CLI.START",
    ]) {
      expect(LogEvent.safeParse(value).success).toBe(false);
    }
  });

  test("the fallback line is fixed JSONL with an event from the set", () => {
    expect(LOG_FAILED_LINE.endsWith("\n")).toBe(true);
    expect(LogEvent.parse(JSON.parse(LOG_FAILED_LINE).event)).toBe("log.failed");
  });
});

describe("log field allow-lists", () => {
  test.each([
    ["LOG_FIELDS", LOG_FIELDS],
    ["DEBUG_LOG_FIELDS", DEBUG_LOG_FIELDS],
  ])("%s cannot be changed at runtime", (_name, allowList) => {
    const mutable = allowList as Record<string, z.ZodType>;
    expect(Object.isFrozen(allowList)).toBe(true);
    expect(() => {
      mutable.text = z.string();
    }).toThrow();
    expect(() => {
      delete mutable.count;
    }).toThrow();
    expect(() => Object.defineProperty(allowList, "path", { value: z.string() })).toThrow();
    expect(logFieldSchema(allowList, "text")).toBeUndefined();
    expect(logFieldSchema(allowList, "count")).toBeDefined();
  });

  test("inherited keys are never allow-listed", () => {
    expect(Object.getPrototypeOf(LOG_FIELDS)).toBeNull();
    for (const key of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
      expect(logFieldSchema(LOG_FIELDS, key)).toBeUndefined();
    }
  });

  test("debug mode adds ids to the normal keys", () => {
    expect(Object.keys(DEBUG_LOG_FIELDS)).toEqual(
      expect.arrayContaining([...Object.keys(LOG_FIELDS), "engagementId", "chunkId"]),
    );
    expect(logFieldSchema(LOG_FIELDS, "chunkId")).toBeUndefined();
  });
});
