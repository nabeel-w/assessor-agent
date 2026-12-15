import { REDACTED } from "#src/log-fields.ts";

/**
 * Shapes of secrets that must never be stored or printed in clear by accident (BUILD-SPEC P3 and
 * Amendment A1: API keys never reach logs or the audit log). Free text in an audit payload passes
 * through `redactSecretsDeep` before it is sealed, so a key pasted into a name or a note is kept
 * as `[redacted]`. Patterns are a backstop, not the main control: payloads are closed schemas with
 * no field for a key, a passphrase or a code, and an `ApiKey` serialises as `[redacted]` anyway.
 * Known gap, accepted for a backstop and to be stated in the threat model (P6-T5): a secret that
 * was encoded first (base64, URL encoding) is not recognised.
 */
const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  // OpenAI, Anthropic (`sk-ant-`), OpenRouter (`sk-or-`) and other `sk-` keys.
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  // Google API keys (Gemini).
  /\bAIza[0-9A-Za-z_-]{35}/g,
  // AWS access key ids.
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  // GitHub and Slack tokens.
  /\bgh[pousr]_[A-Za-z0-9]{36,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  // An HTTP bearer token.
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi,
  // aa's own recovery code: 68 hex digits in any case, with any spaces or hyphens between them,
  // as crypto's `parseRecoveryCode` accepts. Separators and digits never overlap, so matching
  // stays linear.
  /\b[0-9A-F](?:[\s-]*[0-9A-F]){67}\b/gi,
];

/** `text` with every secret-shaped run replaced by `[redacted]`. */
export const redactSecrets = (text: string): string =>
  SECRET_PATTERNS.reduce((redacted, pattern) => redacted.replace(pattern, REDACTED), text);

/** A plain object: an object literal, or one made with `Object.create(null)`. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * A copy of a JSON-like value with `redactSecrets` applied to every string in it, object keys
 * included; plain objects, null-prototype ones included, come back as plain objects. Values of
 * any other type are kept as they are.
 */
export function redactSecretsDeep(value: unknown): unknown {
  if (typeof value === "string") return redactSecrets(value);
  if (Array.isArray(value)) return value.map(redactSecretsDeep);
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [redactSecrets(key), redactSecretsDeep(inner)]),
    );
  }
  return value;
}
