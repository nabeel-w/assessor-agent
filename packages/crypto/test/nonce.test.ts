import { expect, test } from "bun:test";
import { columnAssociatedData } from "#src/ad.ts";
import { NONCE_BYTES, seal } from "#src/aead.ts";
import { unwrap } from "./support/bytes.ts";
import { randomAeadKey } from "./support/keys.ts";

const SEALS = 1_000_000;
const BATCH = 1_000;

/** BUILD-SPEC, Nonce rule: "A property test checks uniqueness across a million seals." */
test(
  "one key, 1,000,000 seals, 1,000,000 distinct nonces",
  async () => {
    const key = await randomAeadKey();
    const ad = columnAssociatedData({
      table: "chunk",
      column: "text",
      rowId: "1",
      schemaVersion: 1,
    });
    const empty = new Uint8Array(0);
    const nonces = new Set<string>();
    for (let done = 0; done < SEALS; done += BATCH) {
      const batch = await Promise.all(Array.from({ length: BATCH }, () => seal(key, empty, ad)));
      for (const result of batch) {
        const sealed = unwrap(result);
        nonces.add(Buffer.from(sealed.buffer, 1, NONCE_BYTES).toString("base64"));
      }
    }
    expect(nonces.size).toBe(SEALS);
  },
  { timeout: 180_000 },
);
