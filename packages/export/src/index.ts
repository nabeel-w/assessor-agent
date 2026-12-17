/**
 * @aa/export: controls matrix XLSX, report drafts DOCX, Markdown, sealed package.
 * `loadDecidedControls` reads what every deliverable rests on: the controls an assessor decided,
 * with their evidence references (principle P4). `exportEngagement` builds the controls matrix
 * of `aa export` (P6-T1, FR-32) into the encrypted `exports/` and, with `--out`, writes the
 * stored exports in clear (`writeStoredExports`). `sealEngagement` writes the signed pack of
 * `aa seal` and `verifySealedPack` checks one offline (P6-T3, FR-36); `exportAuditTrail` writes
 * the decrypted trail of `aa audit export`.
 */
export { type AuditExportInput, exportAuditTrail } from "#src/audit-export.ts";
export {
  type DecidedControl,
  type DecidedControls,
  type EvidenceReference,
  loadDecidedControls,
} from "#src/decided.ts";
export { type ExportInput, exportEngagement, writeStoredExports } from "#src/export.ts";
export {
  controlsMatrixCsv,
  controlsMatrixRow,
  controlsMatrixTable,
  controlsMatrixXlsx,
} from "#src/matrix.ts";
export { PACK_AUDIT_TRAIL, PACK_EXPORTS, type SealInput, sealEngagement } from "#src/seal.ts";
export { type PackVerifyOptions, verifySealedPack } from "#src/verify.ts";
