import { type BannedPattern, nodeModule, scanBanned, valueUse } from "#src/banned.ts";
import type { Repo } from "#src/repo.ts";
import type { CheckReport } from "#src/types.ts";

/** Crypto lives only in packages/crypto; SQL only in packages/store (BUILD-SPEC P7, guardrail 4). */
const CRYPTO_WORKSPACE = "packages/crypto";
const STORE_WORKSPACE = "packages/store";

/** Bun's crypto APIs: secrets (keychain), password hashing and the hashers. */
const CRYPTO_BUN_APIS = [
  "secrets",
  "password",
  "CryptoHasher",
  "SHA1",
  "SHA224",
  "SHA256",
  "SHA384",
  "SHA512",
  "SHA512_256",
  "MD4",
  "MD5",
];

/** The one workspace that may start a child process (owner decision, docs/decisions/0005). */
const SANDBOX_WORKSPACE = "packages/sandbox";

/** Bun's APIs that start or replace a process. */
const SPAWN_BUN_APIS = ["spawn", "spawnSync", "$", "openInEditor"];

/**
 * The module that refuses the network in the parse child pins properties of `Bun` and
 * `globalThis` by passing each object to one helper, which is a host escape by design.
 */
const OFFLINE_GUARD_FILE = "packages/core/src/offline.ts";

const GLOBAL = String.raw`\b(?:globalThis|window|self)\s*\??\.\s*`;

/** eval and the Function constructor, called, constructed or passed as a value. */
const EVAL_TOKEN = new RegExp(
  [
    valueUse("eval"),
    `${GLOBAL}(?:eval|Function)\\b`,
    String.raw`(?<![\w$.])Function\s*\(`,
    String.raw`\bnew\s+Function\b`,
    String.raw`\bReflect\s*\??\.\s*(?:construct|apply)\s*\(\s*Function\b`,
    // Every function's constructor is Function: `[].constructor.constructor("…")()`,
    // `const { constructor: F } = f`. Product code has no other reason to name it.
    String.raw`\.\s*constructor\b`,
    String.raw`(?<![\w$.])constructor\s*:`,
    String.raw`(?<=[{,]\s*)constructor\s*[,}]`,
  ].join("|"),
  "g",
);

/**
 * Ways to load a module other than a static import or a `require("literal")` call:
 * `createRequire` and `getBuiltinModule` (`process.getBuiltinModule("module")` reaches
 * `createRequire` by a computed key, and any other built-in past the import rules; `node:module`
 * itself is refused as an import below), `module` in any value use (`module.require`, `const m = module`,
 * `const { require: r } = module`; product code is ESM and has no `module`; an ambient
 * `declare module "x"` is allowed), `mainModule`
 * (`process.mainModule.require`), `require` used as a value (`const r = require`,
 * `require.call`, `require?.(x)`), and `import.meta` used other than as `import.meta.<name>`
 * with a name other than `require`. That covers `import.meta.require`, `import.meta["require"]`
 * (the lexer reads it as dot access), computed access and `import.meta` passed or destructured.
 */
const REQUIRE_TOKEN = new RegExp(
  [
    String.raw`\bcreateRequire\b`,
    String.raw`\bgetBuiltinModule\b`,
    // `declare module "x" {…}` is a type declaration, erased at run time; on one line only, as
    // TypeScript reads `declare` then a line break as an identifier.
    `(?<!\\bdeclare[ \\t]+)(?:${valueUse("module")})`,
    String.raw`\bmainModule\b`,
    String.raw`(?<![\w$.])require\b(?!\s*\??\s*:)(?!\s*\()`,
    String.raw`(?<=\?\s*)require\b(?!\s*\()`,
    `${GLOBAL}require\\b`,
    String.raw`\bimport\s*\.\s*meta\b(?!\s*\??\.\s*(?!require\b)[A-Za-z_$])`,
  ].join("|"),
  "g",
);

/**
 * The one sanctioned worker thread (BUILD-SPEC P2-T5): the OCR engine's thread and the script it
 * runs, which tools/build bundles as the binary's second entrypoint. Exempt by file, not by
 * workspace, so no other file in packages/parse can start a thread.
 */
const OCR_THREAD_FILES = [
  "packages/parse/src/ocr/thread.ts",
  "packages/parse/src/ocr/ocr-worker.ts",
];

/**
 * The one file that may use `bun:ffi` (decision 0007, #85): the Windows Job Object that contains
 * the parse worker's process tree. Exempt by file, so no other sandbox file can load native code.
 */
const JOB_OBJECT_FILE = "packages/sandbox/src/job-object.ts";

/** Worker threads run a module that no import names; `Worker` in any value use. */
const WORKER_TOKEN = new RegExp(`${valueUse("Worker")}|${GLOBAL}Worker\\b`, "g");

/**
 * The crypto and SQL rules apply to every code file of every workspace, tests included. The
 * rest (`productOnly`) apply to product code: everything outside test folders.
 * `crypto.getRandomValues` and `crypto.randomUUID` are allowed (owner decision pending).
 */
export const LOCATION_PATTERNS: readonly BannedPattern[] = [
  {
    rule: "location/crypto",
    message: `crypto.subtle, SubtleCrypto and Bun's crypto APIs (${CRYPTO_BUN_APIS.join(", ")}) belong in packages/crypto`,
    exempt: [CRYPTO_WORKSPACE],
    token: new RegExp(
      `${valueUse("subtle")}|\\bcrypto\\s*\\??\\.\\s*subtle\\b|\\bSubtleCrypto\\b`,
      "g",
    ),
    hostApi: { Bun: CRYPTO_BUN_APIS },
  },
  {
    rule: "location/crypto",
    message: "node:crypto may only be imported in packages/crypto",
    exempt: [CRYPTO_WORKSPACE],
    ref: nodeModule("crypto"),
  },
  {
    rule: "location/sql",
    message: "bun:sqlite and Bun's SQL client (Bun.SQL, Bun.sql) belong in packages/store",
    exempt: [STORE_WORKSPACE],
    ref: (ref) => ref.specifier === "bun:sqlite",
    hostApi: { Bun: ["SQL", "sql"] },
  },
  {
    rule: "location/eval",
    message: "eval and the Function constructor are banned in product code",
    productOnly: true,
    token: EVAL_TOKEN,
    hostApi: { globalThis: ["eval", "Function"] },
  },
  {
    rule: "location/native",
    message: `bun:ffi, native addons (.node files) and process.dlopen are banned in product code outside ${JOB_OBJECT_FILE}`,
    productOnly: true,
    exempt: [JOB_OBJECT_FILE],
    ref: (ref) => ref.specifier === "bun:ffi" || (ref.specifier?.endsWith(".node") ?? false),
    token: /\bprocess\s*\??\.\s*dlopen\b/g,
    hostApi: { process: ["dlopen"] },
  },
  {
    rule: "location/require",
    message:
      "node:module, createRequire, getBuiltinModule, module, mainModule, import.meta.require and require other than called on a literal are banned in product code; use static imports",
    productOnly: true,
    token: REQUIRE_TOKEN,
    ref: nodeModule("module"),
    hostApi: {
      globalThis: ["require", "module"],
      process: ["getBuiltinModule", "mainModule"],
    },
  },
  {
    rule: "location/worker",
    message: `Worker and node:worker_threads are banned in product code outside the OCR thread (${OCR_THREAD_FILES.join(", ")})`,
    productOnly: true,
    exempt: OCR_THREAD_FILES,
    token: WORKER_TOKEN,
    ref: nodeModule("worker_threads"),
    hostApi: { globalThis: ["Worker"] },
  },
  {
    // Same rule as threads (a plugin, like a thread, loads code no import names), no exemption.
    rule: "location/worker",
    message: "Bun.plugin is banned in product code: it changes how modules resolve",
    productOnly: true,
    hostApi: { Bun: ["plugin"] },
  },
  {
    rule: "location/computed-import",
    message: "dynamic import or require of a computed path is banned in product code",
    productOnly: true,
    ref: (ref) => ref.specifier === null,
  },
  {
    rule: "location/process-binding",
    message: "process.binding is banned in product code",
    productOnly: true,
    token: /\bprocess\s*\??\.\s*(?:binding|_linkedBinding)\b/g,
    hostApi: { process: ["binding", "_linkedBinding"] },
  },
  {
    rule: "location/spawn",
    message: `child processes (node:child_process, ${SPAWN_BUN_APIS.map((name) => `Bun.${name}`).join(", ")}, process.execve) are only allowed in ${SANDBOX_WORKSPACE}`,
    productOnly: true,
    exempt: [SANDBOX_WORKSPACE],
    ref: nodeModule("child_process"),
    hostApi: { Bun: SPAWN_BUN_APIS, process: ["execve"] },
  },
  {
    rule: "location/host-escape",
    message:
      "Bun, process and globalThis may only be used by naming a property (`Bun.file`, `const { argv } = process`); aliases, computed keys, spreads and passing them on hide which API is reached",
    productOnly: true,
    exempt: [OFFLINE_GUARD_FILE],
    hostEscape: ["Bun", "process", "globalThis"],
  },
];

/** check:location — crypto and SQL only in their packages; no eval, FFI or native code anywhere. */
export function checkLocation(repo: Repo): CheckReport {
  return { violations: scanBanned(repo, LOCATION_PATTERNS) };
}
