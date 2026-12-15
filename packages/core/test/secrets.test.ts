import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { REDACTED, redactSecrets, redactSecretsDeep } from "#src/index.ts";

/** Synthetic secrets of every shape the redactor knows (guardrail 10: none is real). */
const PLANTED = [
  "sk-test-PLANTED-a1t1-0000000000",
  "sk-ant-api03-PLANTEDplantedPLANTED",
  `AIzaSyPLANTED${"0".repeat(26)}`,
  "AKIAPLANTED000000000",
  `ghp_${"P".repeat(36)}`,
  "xoxb-PLANTED-000000",
  "Bearer PLANTEDtoken.0000000000",
  "-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIPLANTED\n-----END PRIVATE KEY-----",
  Array.from({ length: 17 }, () => "ABCD").join("-"),
];

describe("secret redaction", () => {
  test.each(PLANTED)("removes %p wherever it sits in text", (secret) => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (before, after) => {
        const redacted = redactSecrets(`${before} ${secret} ${after}`);
        expect(redacted).toContain(REDACTED);
        expect(redacted).not.toContain(secret);
      }),
    );
  });

  test("leaves ordinary text alone", () => {
    for (const text of ["Synthetic Pty Ltd", "ISM-1234 sk-short", "policies/patching.docx"]) {
      expect(redactSecrets(text)).toBe(text);
    }
  });

  test("reaches every string of a JSON value, keys included, and keeps other values", () => {
    const secret = PLANTED[0] as string;
    const value = { name: secret, list: [1, true, null, `x ${secret}`], [secret]: { n: 2 } };
    const redacted = JSON.stringify(redactSecretsDeep(value));
    expect(redacted).not.toContain(secret);
    expect(redactSecretsDeep(value)).toEqual({
      name: REDACTED,
      list: [1, true, null, `x ${REDACTED}`],
      [REDACTED]: { n: 2 },
    });
  });
});
