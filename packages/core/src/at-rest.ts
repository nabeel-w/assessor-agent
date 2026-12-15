import { z } from "zod";

/**
 * Which record fields the store may keep in clear (BUILD-SPEC, Data security: what is plaintext
 * on disk). The store encrypts every field of a stored record unless its schema is marked here,
 * so a field nobody thought about is encrypted, never leaked: the mark fails closed. Only ids,
 * timestamps we generate and closed sets of states we set are marked; none can hold client text.
 */
const storedInClear = z.registry<{ readonly inClear: true }>();

/**
 * A copy of `schema` that the store keeps in clear. Mark the whole field, `.optional()` included;
 * the original schema stays unmarked, so marking a shared schema here changes nothing elsewhere.
 */
export function plaintextAtRest<T extends z.ZodType>(schema: T): T {
  const copy = schema.clone() as T;
  storedInClear.add(copy, { inClear: true });
  return copy;
}

/** True when the store keeps this field schema in clear; every other field is encrypted. */
export const isStoredInClear = (field: z.ZodType): boolean => storedInClear.has(field);

/** The schema of a record the store keeps: an object of fields, one column each. */
export type RecordSchema = z.ZodObject;
/** The record type of a stored record schema. */
export type RecordOf<S extends RecordSchema> = z.output<S>;
