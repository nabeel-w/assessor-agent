import { aaError, err, type Result } from "@aa/core";
import { type EngagementStore, sealWriterOf } from "#src/store.ts";
import { AUDIT_TABLE } from "#src/tables.ts";

/**
 * `@aa/store/audit`: the audit table and the seal writer, for `@aa/audit` alone (check:deps
 * refuses this entry in any other package's product code). Any other package that held them
 * could insert entries outside the chain or overwrite `audit/seal.json`: it could forge nothing,
 * but it could break the log. Reading the rows (`sealedRows`) and the seal (`readSeal`) stays on
 * the store and the sealed reader, because it changes nothing.
 */
export { AUDIT_TABLE };

const NOT_A_STORE = aaError("INTERNAL_UNEXPECTED", "The store was not opened by openStore");

/** Replaces the store's `audit/seal.json` atomically; USER_ENGAGEMENT_LOCKED while locked. */
export function writeAuditSeal(store: EngagementStore, text: string): Promise<Result<void>> {
  const write = sealWriterOf(store);
  return write === undefined ? Promise.resolve(err(NOT_A_STORE)) : write(text);
}
