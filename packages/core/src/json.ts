import type { z } from "zod";
import type { AaError } from "#src/errors.ts";
import { err, ok, type Result } from "#src/result.ts";

/**
 * Parses JSON text and validates it against a schema in one step. Invalid JSON and a value that
 * fails the schema both become `invalid(cause)`, so callers choose the error code and message.
 */
export function parseJson<S extends z.ZodType>(
  schema: S,
  text: string,
  invalid: (cause: unknown) => AaError,
): Result<z.output<S>> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    return err(invalid(cause));
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? ok(parsed.data) : err(invalid(parsed.error));
}
