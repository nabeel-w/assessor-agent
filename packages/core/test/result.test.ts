import { describe, expect, test } from "bun:test";
import { aaError } from "#src/errors.ts";
import {
  andThen,
  err,
  fromPromise,
  fromThrowable,
  isErr,
  isOk,
  map,
  mapErr,
  ok,
  type Result,
  unwrapOr,
} from "#src/result.ts";

const notFound = aaError("USER_NOT_FOUND", "Not found");
const nonNegative = (n: number): Result<number> => (n >= 0 ? ok(n) : err(notFound));
const good = nonNegative(2);
const bad = nonNegative(-1);

describe("Result", () => {
  test("ok and err build the two variants", () => {
    expect(good).toEqual({ ok: true, value: 2 });
    expect(bad).toEqual({ ok: false, error: notFound });
  });

  test("isOk and isErr narrow", () => {
    expect(isOk(good)).toBe(true);
    expect(isErr(good)).toBe(false);
    expect(isOk(bad)).toBe(false);
    expect(isErr(bad)).toBe(true);
  });

  test("map transforms only the value", () => {
    expect(map(good, (n) => n * 10)).toEqual(ok(20));
    expect(map(bad, (n) => n * 10)).toBe(bad);
  });

  test("mapErr transforms only the error", () => {
    expect(mapErr(bad, (e) => e.code)).toEqual(err("USER_NOT_FOUND"));
    expect(mapErr(good, (e) => e.code)).toEqual(ok(2));
  });

  test("andThen chains and short-circuits", () => {
    const half = (n: number): Result<number> =>
      n % 2 === 0 ? ok(n / 2) : err(aaError("USER_INVALID_ARGUMENT", "Odd number"));
    expect(andThen(good, half)).toEqual(ok(1));
    expect(andThen(ok(3), half)).toEqual(err(aaError("USER_INVALID_ARGUMENT", "Odd number")));
    expect(andThen(bad, half)).toBe(bad);
  });

  test("unwrapOr returns the value or the fallback", () => {
    expect(unwrapOr(good, 0)).toBe(2);
    expect(unwrapOr(bad, 0)).toBe(0);
  });
});

describe("fromPromise", () => {
  test("resolves to ok", async () => {
    expect(await fromPromise(Promise.resolve(5))).toEqual(ok(5));
  });

  test("a rejection becomes INTERNAL_UNEXPECTED with the cause kept", async () => {
    const cause = new Error("boom");
    const result = await fromPromise(Promise.reject(cause));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INTERNAL_UNEXPECTED");
      expect(result.error.cause).toBe(cause);
    }
  });

  test("a custom mapper decides the error", async () => {
    const result = await fromPromise(Promise.reject(new Error("x")), () => "mapped");
    expect(result).toEqual(err("mapped"));
  });
});

describe("fromThrowable", () => {
  const parse = fromThrowable((text: string): unknown => JSON.parse(text));

  test("returns ok when the function returns", () => {
    expect(parse('{"a":1}')).toEqual(ok({ a: 1 }));
  });

  test("a throw becomes INTERNAL_UNEXPECTED", () => {
    const result = parse("{");
    expect(isErr(result) && result.error.code).toBe("INTERNAL_UNEXPECTED");
  });

  test("a custom mapper decides the error", () => {
    const strict = fromThrowable(
      (text: string): unknown => JSON.parse(text),
      (cause) => aaError("INTERNAL_PARSE_FAILED", "Bad JSON", cause),
    );
    const result = strict("{");
    expect(isErr(result) && result.error.code).toBe("INTERNAL_PARSE_FAILED");
  });
});
