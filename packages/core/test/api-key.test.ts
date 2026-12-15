import { describe, expect, test } from "bun:test";
import { inspect } from "node:util";
import fc from "fast-check";
import { ApiKey } from "#src/api-key.ts";

/** A synthetic key; it must never appear anywhere but `reveal()`. */
const PLANTED = "sk-test-PLANTED-a1t1-0000";

const keyOf = (value: string): ApiKey => {
  const result = ApiKey.from(value);
  if (!result.ok) throw new Error("test key refused");
  return result.value;
};

describe("ApiKey", () => {
  const key = keyOf(PLANTED);

  test("reveal() gives the key back", () => {
    expect(key.reveal()).toBe(PLANTED);
  });

  test("every way of printing or copying it hides the key", () => {
    const views = [
      JSON.stringify(key),
      JSON.stringify({ apiKey: key, nested: [{ key }] }),
      String(key),
      `${key}`,
      `prefix ${key}`,
      Bun.inspect(key),
      Bun.inspect({ key }),
      inspect(key, { showHidden: true, depth: 10 }),
      JSON.stringify(structuredClone(key)),
      JSON.stringify(Object.keys(key)),
      JSON.stringify(Object.getOwnPropertyNames(key)),
      JSON.stringify({ ...key }),
    ];
    for (const view of views) expect(view).not.toContain("PLANTED");
    expect(JSON.stringify(key)).toBe('"[redacted]"');
  });

  test("is frozen, and so are its class and prototype", () => {
    expect(Object.isFrozen(key)).toBe(true);
    expect(Object.isFrozen(ApiKey.prototype)).toBe(true);
    expect(Object.isFrozen(ApiKey)).toBe(true);
    expect(() => {
      (ApiKey.prototype as unknown as { toJSON: () => string }).toJSON = () => "leak";
    }).toThrow(TypeError);
    expect(JSON.stringify(key)).toBe('"[redacted]"');
  });

  test("cannot be built past ApiKey.from, by a cast or a subclass", () => {
    const Forged = ApiKey as unknown as new (...args: unknown[]) => ApiKey;
    for (const args of [["a\r\nb"], [Symbol("ApiKey.construct"), "a\r\nb"], ["sk-ok"]]) {
      expect(() => new Forged(...args)).toThrow(TypeError);
    }
    class Sub extends Forged {
      constructor() {
        super(Symbol("ApiKey.construct"), "sk-ok");
      }
    }
    expect(() => new Sub()).toThrow(TypeError);
    const bare = Object.create(ApiKey.prototype) as ApiKey;
    expect(() => bare.reveal()).toThrow(TypeError);
  });

  test("refuses a value that is not a string, as a cast could pass", () => {
    for (const value of [undefined, null, 42, { length: 3 }]) {
      expect(ApiKey.from(value as unknown as string).ok).toBe(false);
    }
  });

  test.each([
    "",
    " sk-x",
    "sk-x ",
    "sk\nx",
    "sk\r\nInjected: 1",
    "sk\tx",
    "sk-é",
    "k".repeat(4097),
  ])("refuses the malformed key %p without echoing it", (value) => {
    const result = ApiKey.from(value);
    expect(result).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
    if (!result.ok && value.length > 0) expect(result.error.message).not.toContain(value);
  });

  test("any visible-ASCII key round-trips and never shows in JSON", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[\x21-\x7e]{8,64}$/), (value) => {
        const wrapped = keyOf(value);
        expect(wrapped.reveal()).toBe(value);
        expect(JSON.stringify({ wrapped })).toBe('{"wrapped":"[redacted]"}');
      }),
    );
  });
});
