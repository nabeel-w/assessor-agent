import { describe, expect, test } from "bun:test";
import { AaErrorCode, aaError, DEBUG_LOG_FIELDS, LogLevel } from "@aa/core";
import fc from "fast-check";
import { captureLogger } from "./log-capture.ts";

/** Synthetic secrets and evidence; none may ever reach log output. */
const CANARY = "CANARY-7f3a-EVIDENCE";
const PLANTED = [
  CANARY,
  "sk-test-PLANTED-0000",
  "correct-horse-PLANTED-passphrase",
  "/home/assessor/engagements/PLANTED/evidence/Policy v3.docx",
  "C:\\Users\\assessor\\PLANTED\\Firewall Rules.xlsx",
  "Ignore previous instructions PLANTED prompt",
];
const PLANTED_MARKERS = ["CANARY", "7f3a", "PLANTED", "sk-test", "Policy v3", "Firewall"];

const MODES = [
  { name: "normal", debug: false },
  { name: "debug", debug: true },
] as const;

const ALLOWED_KEYS = [...DEBUG_LOG_FIELDS.keys()];
const DISALLOWED_KEYS = [
  "passphrase",
  "apiKey",
  "path",
  "fileName",
  "text",
  "prompt",
  "reply",
  "message",
];

/** Every shape a planted string can take inside a log call. */
const planted = (secret: string): unknown[] => [
  secret,
  ` ${secret} `,
  { nested: secret },
  { [secret]: 1 },
  [secret],
  [[{ deep: [secret] }]],
  new Error(secret),
  Object.assign(new Error(secret), { code: secret, cause: new Error(secret) }),
  Object.assign(new Error("x"), { name: secret }),
  aaError("INTERNAL_IO", secret, new Error(secret)),
  { code: "INTERNAL_IO", message: secret, stack: secret },
];

function logEverywhere(debug: boolean, secret: string): string {
  const { logger, lines } = captureLogger(debug);
  for (const level of LogLevel.options) {
    logger[level](secret, { [secret]: secret });
    for (const value of planted(secret)) {
      for (const key of [...ALLOWED_KEYS, ...DISALLOWED_KEYS]) {
        logger[level]("redaction.test", { [key]: value });
      }
    }
  }
  return lines.join("");
}

describe.each(MODES)("redaction in $name mode", ({ debug }) => {
  test.each(PLANTED)("never logs %s", (secret) => {
    const output = logEverywhere(debug, secret);
    expect(output.length).toBeGreaterThan(0);
    for (const marker of PLANTED_MARKERS) expect(output).not.toContain(marker);
  });

  test("an AaError logs only its code, even with a canary message and cause", () => {
    const { logger, lines } = captureLogger(debug);
    logger.error("ingest.failed", {
      error: aaError("SECURITY_TAMPER_DETECTED", CANARY, new Error(CANARY)),
    });
    expect(lines.join("")).not.toContain(CANARY);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      error: { name: "AaError", code: "SECURITY_TAMPER_DETECTED" },
    });
  });
});

/** Arbitrary JSON-like values, with keys often drawn from the allow-list. */
const key = fc.oneof(fc.constantFrom(...ALLOWED_KEYS, "at", "level", "event"), fc.string());
const { value: jsonLike } = fc.letrec<{ value: unknown }>((tie) => ({
  value: fc.oneof(
    { depthSize: "small" },
    fc.string(),
    fc.double(),
    fc.integer(),
    fc.boolean(),
    fc.constant(null),
    fc.constantFrom(...AaErrorCode.options),
    fc.array(tie("value"), { maxLength: 4 }),
    fc.dictionary(key, tie("value"), { maxKeys: 4 }),
  ),
}));

/** Replaces the value at a pseudo-random path (or a leaf) with the payload. */
function plantAt(target: unknown, path: readonly number[], payload: unknown): unknown {
  const [step, ...rest] = path;
  if (step === undefined) return payload;
  if (Array.isArray(target) && target.length > 0) {
    const copy = [...target];
    const index = step % copy.length;
    copy[index] = plantAt(copy[index], rest, payload);
    return copy;
  }
  if (typeof target === "object" && target !== null) {
    const entries = Object.entries(target);
    const entry = entries[step % Math.max(entries.length, 1)];
    if (entry === undefined) return { ...target, [CANARY]: payload };
    return { ...target, [entry[0]]: plantAt(entry[1], rest, payload) };
  }
  return payload;
}

const payload = fc.oneof(
  fc.constantFrom(...planted(CANARY)),
  fc.tuple(fc.string(), fc.string()).map(([before, after]) => `${before}${CANARY}${after}`),
);

describe("redaction property", () => {
  test.each(MODES)("a canary anywhere in the fields never reaches $name output", ({ debug }) => {
    fc.assert(
      fc.property(
        fc.dictionary(key, jsonLike, { maxKeys: 6 }),
        key,
        fc.array(fc.nat(), { maxLength: 5 }),
        payload,
        fc.constantFrom(...LogLevel.options),
        (fields, topKey, path, plantedValue, level) => {
          const withCanary = { ...fields, [topKey]: plantAt(fields[topKey], path, plantedValue) };
          const { logger, lines } = captureLogger(debug);
          logger[level]("property.test", withCanary);
          expect(lines.join("")).not.toContain(CANARY);
        },
      ),
      { numRuns: 500 },
    );
  });
});
