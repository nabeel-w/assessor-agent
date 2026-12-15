import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { aaError, parseJson } from "#src/index.ts";

const invalid = () => aaError("INTERNAL_PARSE_FAILED", "invalid");
const Point = z.strictObject({ x: z.number() });

describe("parseJson", () => {
  test("returns the parsed, validated value", () => {
    expect(parseJson(Point, '{"x": 1}', invalid)).toEqual({ ok: true, value: { x: 1 } });
  });

  test("text that is not JSON becomes the caller's error", () => {
    const result = parseJson(Point, "{x:", invalid);
    expect(result.ok ? undefined : result.error.code).toBe("INTERNAL_PARSE_FAILED");
  });

  test("JSON that fails the schema becomes the caller's error, with the zod error as cause", () => {
    const causes: unknown[] = [];
    const result = parseJson(Point, '{"x": "1"}', (cause) => {
      causes.push(cause);
      return invalid();
    });
    expect(result.ok).toBe(false);
    expect(causes[0]).toBeInstanceOf(z.ZodError);
  });
});
