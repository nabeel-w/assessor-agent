/** Helpers for records whose optional fields take no `undefined` (`exactOptionalPropertyTypes`). */

interface Schema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

/** `value` if it passes `schema`, else undefined, so a record never carries an unexpected value. */
export function only<T>(schema: Schema<T>, value: unknown): T | undefined {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** The object without its undefined fields (the schemas' optional fields take no `undefined`). */
export function definedFields<T extends object>(
  fields: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
