import { expect, test } from "bun:test";
import * as crypto from "#src/index.ts";

test("index exports the key hierarchy and the keychain adapter", () => {
  for (const name of [
    "createEngagementKeys",
    "unlockEngagementKeys",
    "unlockWithFallback",
    "MIN_PASSPHRASE_LENGTH",
    "bunKeyStore",
    "KEYCHAIN_SERVICE",
    "kekEntryName",
  ]) {
    expect(crypto).toHaveProperty(name);
  }
});

test("index does not export the raw wrap, recovery-code or session building blocks", () => {
  for (const name of [
    "wrapDataKey",
    "unwrapDataKey",
    "importAndWipe",
    "openSession",
    "formatRecoveryCode",
    "parseRecoveryCode",
    "kdfOf",
    "createEngagementKeysWith",
    "unlockEngagementKeysWith",
    "unlockWithFallbackWith",
  ]) {
    expect(crypto).not.toHaveProperty(name);
  }
});

test("index offers no way to pass another passphrase KDF", async () => {
  // `PassphraseKdf` is a type, so it is checked in the index's source text.
  const source = await Bun.file(new URL("../src/index.ts", import.meta.url)).text();
  expect(source).not.toMatch(/passphraseKdf|PassphraseKdf|With\b/);
});
