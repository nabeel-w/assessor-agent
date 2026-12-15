import { argon2Sync } from "node:crypto";
import { fromChecks, medianMs, type SpikeItem, timeRuns } from "#src/result.ts";

/** BUILD-SPEC Data security, passphrase key: Argon2id, 16-byte salt, m = 64 MiB, t = 3, p = 1. */
export const SPEC_PARAMS = { memoryKiB: 65_536, passes: 3, parallelism: 1, tagLength: 32 } as const;
const RUNS = 3;

/** RFC 9106 section 5.3 Argon2id test vector: proves the implementation, not just that it runs. */
const RFC9106 = {
  message: Buffer.alloc(32, 0x01),
  nonce: Buffer.alloc(16, 0x02),
  secret: Buffer.alloc(8, 0x03),
  associatedData: Buffer.alloc(12, 0x04),
  parallelism: 4,
  tagLength: 32,
  memory: 32,
  passes: 3,
  expected: "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659",
} as const;

/** Synthetic passphrase and salt; nothing here is a real secret. */
const PASSPHRASE = "synthetic spike passphrase";
const SALT = Buffer.alloc(16, 0x2a);

function deriveSpecKey(): Buffer {
  return argon2Sync("argon2id", {
    message: PASSPHRASE,
    nonce: SALT,
    parallelism: SPEC_PARAMS.parallelism,
    tagLength: SPEC_PARAMS.tagLength,
    memory: SPEC_PARAMS.memoryKiB,
    passes: SPEC_PARAMS.passes,
  });
}

function timing(samples: number[]): string {
  return `median ${medianMs(samples)} ms (runs: ${samples.map(Math.round).join(", ")})`;
}

/** The spec's choice (Package decisions, built in): `node:crypto` argon2Sync, raw 32-byte key. */
export const argon2NodeItem: SpikeItem = {
  name: "argon2id-node-crypto",
  async run() {
    const { expected, ...params } = RFC9106;
    const vector = argon2Sync("argon2id", params).toString("hex") === expected;
    const keys: Buffer[] = [];
    const samples = await timeRuns(RUNS, () => keys.push(deriveSpecKey()));
    const deterministic = keys.every(
      (k) => k.length === 32 && k.equals(keys[0] ?? Buffer.alloc(0)),
    );
    return fromChecks(
      { "RFC 9106 test vector": vector, "32-byte deterministic key": deterministic },
      `RFC 9106 vector ${vector ? "matches" : "differs"}; m=64MiB t=3 p=1: ${timing(samples)}`,
    );
  },
};

/** `Bun.password` gives a PHC string, not a raw key; measured for comparison only. */
export const argon2BunItem: SpikeItem = {
  name: "argon2id-bun-password",
  async run() {
    const options = {
      algorithm: "argon2id",
      memoryCost: SPEC_PARAMS.memoryKiB,
      timeCost: SPEC_PARAMS.passes,
    } as const;
    let hash = "";
    const samples = await timeRuns(RUNS, async () => {
      hash = await Bun.password.hash(PASSPHRASE, options);
    });
    const checks = {
      "PHC parameters m=65536,t=3,p=1": hash.startsWith("$argon2id$v=19$m=65536,t=3,p=1$"),
      "verify accepts": await Bun.password.verify(PASSPHRASE, hash),
      "verify rejects": !(await Bun.password.verify(`${PASSPHRASE}!`, hash)),
    };
    return fromChecks(checks, `Bun.password m=64MiB t=3 (p fixed at 1): ${timing(samples)}`);
  },
};
