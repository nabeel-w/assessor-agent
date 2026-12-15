/**
 * @aa/audit: the hash-chained, signed audit log (BUILD-SPEC P8, P1-T5). `openAuditLog` appends
 * typed events while an engagement is unlocked; `verifyAuditLog` checks a log offline with only
 * its public key.
 */
export { type AuditHead, type AuditLog, type OpenAuditLogInput, openAuditLog } from "#src/log.ts";
export { type VerifyOptions, verifyAuditLog } from "#src/verify.ts";
