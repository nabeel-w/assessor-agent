import { aaError } from "#src/errors.ts";
import { INSPECT_CUSTOM } from "#src/inspect.ts";
import { REDACTED } from "#src/log-fields.ts";
import { err, ok, type Result } from "#src/result.ts";

const MAX_KEY_LENGTH = 4096;
/**
 * Visible ASCII only: the key goes into an HTTP header, so whitespace and control characters
 * (a CR or LF would split the header) are refused rather than trimmed.
 */
const KEY_PATTERN = /^[\x21-\x7e]+$/;

const MALFORMED_KEY = aaError("USER_INVALID_ARGUMENT", "The API key is malformed");

/**
 * A hosted provider's API key (Amendment A1), held so it cannot leak by accident: JSON, string
 * conversion, `console`, `Bun.inspect` and `structuredClone` all see `[redacted]` or nothing,
 * because the value lives in a private field. Only the model client calls `reveal()`, to build
 * the request header; nothing else needs the value.
 */
export class ApiKey {
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
    Object.freeze(this);
  }

  /** Wraps a key after checking its form; the error never carries the value. */
  static from(value: string): Result<ApiKey> {
    if (value.length > MAX_KEY_LENGTH || !KEY_PATTERN.test(value)) return err(MALFORMED_KEY);
    return ok(new ApiKey(value));
  }

  /** The key itself, for the request header only. Never log, print, store or serialise it. */
  reveal(): string {
    return this.#value;
  }

  toJSON(): string {
    return REDACTED;
  }

  toString(): string {
    return REDACTED;
  }

  [Symbol.toPrimitive](): string {
    return REDACTED;
  }

  [INSPECT_CUSTOM](): string {
    return `ApiKey(${REDACTED})`;
  }
}
