import { type Argon2idParams, EngagementId, type KeyStorePort, memoryKeyStore } from "@aa/core";
import { columnAssociatedData } from "#src/ad.ts";
import { importAeadKey, open, seal } from "#src/aead.ts";
import { argon2id } from "#src/argon2.ts";
import { createEngagementKeys, type PassphraseKdf } from "#src/engagement-keys.ts";
import type { EngagementSession } from "#src/engagement-session.ts";
import { aeadKeyLabel, deriveAeadKey } from "#src/kdf.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { ARGON2ID_TEST_COST } from "./argon2-fast.ts";
import { unwrap, utf8 } from "./bytes.ts";

export const PASSPHRASE = "correct horse battery staple";

/**
 * A cheap Argon2id KDF that counts its calls and records the parameters it was given. It ignores
 * those parameters and runs at the test-only cost, so the stored parameters stay the spec's.
 */
export function countingKdf() {
  const params: Argon2idParams[] = [];
  const kdf: PassphraseKdf = async (passphrase, salt, given) => {
    params.push(given);
    const password = new TextEncoder().encode(passphrase.normalize("NFC"));
    const raw = argon2id({ password, salt, cost: ARGON2ID_TEST_COST, tagLength: KEY_BYTES });
    return importAeadKey(raw);
  };
  return { kdf, params, calls: () => params.length };
}

/** A new engagement with a fresh id, an in-memory keychain and the counting KDF. */
export async function newEngagement(
  options: { keyStore?: KeyStorePort; recovery?: boolean; passphrase?: string } = {},
) {
  const counter = countingKdf();
  const keyStore = options.keyStore ?? memoryKeyStore();
  const deps = { keyStore, passphraseKdf: counter.kdf };
  const engagementId = EngagementId.generate();
  const created = unwrap(
    await createEngagementKeys(
      {
        engagementId,
        passphrase: options.passphrase ?? PASSPHRASE,
        ...(options.recovery === undefined ? {} : { recovery: options.recovery }),
      },
      deps,
    ),
  );
  return { engagementId, created, deps, counter, keyStore };
}

const probeAd = columnAssociatedData({
  table: "probe",
  column: "value",
  rowId: "1",
  schemaVersion: 1,
});

/** True when both sessions hold the same DK: a subkey of one opens what the other's sealed. */
export async function sameDataKey(a: EngagementSession, b: EngagementSession): Promise<boolean> {
  const subkey = async (session: EngagementSession) =>
    unwrap(await deriveAeadKey(unwrap(session.rootKey()), aeadKeyLabel.vectors));
  const sealed = unwrap(await seal(await subkey(a), utf8("probe"), probeAd));
  return (await open(await subkey(b), sealed, probeAd)).ok;
}
