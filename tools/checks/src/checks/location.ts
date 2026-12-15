import { type BannedPattern, nodeModule, scanBanned } from "#src/banned.ts";
import type { Repo } from "#src/repo.ts";
import type { CheckReport } from "#src/types.ts";

/** Crypto lives only in packages/crypto; SQL only in packages/store (BUILD-SPEC P7, guardrail 4). */
const CRYPTO_WORKSPACE = "packages/crypto";
const STORE_WORKSPACE = "packages/store";

export const LOCATION_PATTERNS: readonly BannedPattern[] = [
  {
    rule: "location/crypto",
    message:
      "crypto.subtle, Bun.secrets, Bun.CryptoHasher and Bun.password belong in packages/crypto",
    exempt: [CRYPTO_WORKSPACE],
    token: /\bcrypto\s*\.\s*subtle\b|\bBun\s*\.\s*(?:secrets|CryptoHasher|password)\b/g,
  },
  {
    rule: "location/crypto",
    message: "node:crypto may only be imported in packages/crypto",
    exempt: [CRYPTO_WORKSPACE],
    ref: nodeModule("crypto"),
  },
  {
    rule: "location/sqlite",
    message: "bun:sqlite may only be imported in packages/store",
    exempt: [STORE_WORKSPACE],
    ref: (ref) => ref.specifier === "bun:sqlite",
  },
  {
    rule: "location/eval",
    message: "eval and new Function are banned in product code",
    token: /(?<![\w$.])eval\s*\(|\bnew\s+Function\b/g,
  },
  {
    rule: "location/native",
    message: "bun:ffi and native addons (.node files) are banned in product code",
    ref: (ref) => ref.specifier === "bun:ffi" || (ref.specifier?.endsWith(".node") ?? false),
  },
  {
    rule: "location/computed-import",
    message: "dynamic import or require of a computed path is banned in product code",
    ref: (ref) => ref.specifier === null,
  },
  {
    rule: "location/process-binding",
    message: "process.binding is banned in product code",
    token: /\bprocess\s*\.\s*binding\b/g,
  },
];

/** check:location — crypto and SQL only in their packages; no eval, FFI or native code anywhere. */
export function checkLocation(repo: Repo): CheckReport {
  return { violations: scanBanned(repo, LOCATION_PATTERNS) };
}
