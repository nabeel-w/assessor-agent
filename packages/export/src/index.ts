/**
 * @aa/export: controls matrix XLSX, report drafts DOCX, Markdown, sealed package. `sealEngagement`
 * writes the signed pack of `aa seal` and `verifySealedPack` checks one offline (P6-T3, FR-36);
 * `exportAuditTrail` writes the decrypted trail of `aa audit export`.
 */
export { type AuditExportInput, exportAuditTrail } from "#src/audit-export.ts";
export { PACK_AUDIT_TRAIL, PACK_EXPORTS, type SealInput, sealEngagement } from "#src/seal.ts";
export { type PackVerifyOptions, verifySealedPack } from "#src/verify.ts";
