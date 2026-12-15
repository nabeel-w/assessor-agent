/**
 * @aa/audit: the hash-chained, signed audit log (BUILD-SPEC P8, P1-T5). `createAuditLog` starts a
 * new engagement's log and `openAuditLog` an existing one's, to append typed events while the
 * engagement is unlocked; `verifyAuditLog` checks a log offline with only its public key.
 */
export {
  type AuditHead,
  type AuditLog,
  type CreateAuditLogInput,
  createAuditLog,
  type GenesisAuditEvent,
  type OpenAuditLogInput,
  openAuditLog,
} from "#src/log.ts";
export { type VerifyOptions, verifyAuditLog } from "#src/verify.ts";
