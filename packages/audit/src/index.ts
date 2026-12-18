/**
 * @aa/audit: the hash-chained, signed audit log (BUILD-SPEC P8, P1-T5). `createAuditLog` starts a
 * new engagement's log and `openAuditLog` an existing one's, to append typed events while the
 * engagement is unlocked; `verifyAuditLog` checks a log offline with only its public key. The
 * destruction record `aa destroy` keeps (P1-T6, SR-13) and the manifest of a sealed pack (`aa seal`,
 * P6-T3) are signed and checked here with the same key; `readAuditTrail` opens the whole trail.
 */
export {
  checkDestructionRecord,
  type DestructionFacts,
  destructionRecordText,
  signDestructionRecord,
} from "#src/destruction.ts";
export {
  type AuditHead,
  type AuditLog,
  type CreateAuditLogInput,
  createAuditLog,
  type GenesisAuditEvent,
  type OpenAuditLogInput,
  openAuditLog,
} from "#src/log.ts";
export {
  checkSealManifest,
  type ManifestCheck,
  type ManifestFacts,
  sealManifestText,
  signSealManifest,
} from "#src/manifest.ts";
export { checkRows, DIGESTED_TABLES, digestRows, lockedEvent } from "#src/rows.ts";
export { type AuditTrail, auditTrailJsonl, readAuditTrail } from "#src/trail.ts";
export { type VerifyOptions, verifyAuditLog } from "#src/verify.ts";
