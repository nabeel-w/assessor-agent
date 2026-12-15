import { describe, expect, test } from "bun:test";
import { argon2NodeItem } from "#src/items/argon2.ts";
import { emlItem, type MsgReaderClass, msgItem, msgReaderClass } from "#src/items/email.ts";
import { inkItem } from "#src/items/ink.tsx";
import { runtimeItem } from "#src/items/runtime.ts";
import { sqliteItem } from "#src/items/sqlite.ts";

// Platform-independent items must pass from source on any developer machine. Bun.secrets and
// tesseract.js depend on the host (keychain, worker threads) and are checked only by the spike run.
describe("spike items from source", () => {
  for (const item of [runtimeItem, sqliteItem, argon2NodeItem, inkItem, emlItem, msgItem]) {
    test(item.name, async () => {
      const outcome = await item.run();
      expect(outcome.detail).not.toContain("failed checks");
      expect(outcome.status).toBe("pass");
    });
  }
});

describe("msgReaderClass", () => {
  class Fake {}
  const FakeClass = Fake as unknown as MsgReaderClass;

  test("accepts the class itself (Bun runtime)", () => {
    expect(msgReaderClass(FakeClass) as unknown).toBe(Fake);
  });

  test("accepts module.exports with a default (bundled ESM node mode)", () => {
    expect(msgReaderClass({ default: FakeClass }) as unknown).toBe(Fake);
  });
});
