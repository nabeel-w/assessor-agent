import { join } from "node:path";
import { auditedEngagement, unwrap } from "@aa/audit/testing";
import { ExportName, fixedClock } from "@aa/core";
import { openAuditSigningKey, sha256Of } from "@aa/crypto";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import { evidenceRecord, tempDataRoot } from "@aa/store/testing";

/** When the synthetic packs are sealed. */
export const SEALED_AT = "2026-12-17T01:02:03Z";

/** Synthetic evidence and exports only (guardrail 6). */
export const EVIDENCE = [
  "Synthetic patching policy, version 3.",
  "Synthetic network diagram notes.",
];
export const EXPORTS: Readonly<Partial<Record<ExportName, string>>> = {
  "controls-matrix.xlsx": "synthetic matrix bytes",
  "controls-matrix.csv": "Control,Outcome\r\nISM-9001,Effective\r\n",
};

/**
 * An audited engagement holding `evidence` (each as an encrypted copy and its row) and the
 * `exports`, stored encrypted as `aa export` stores them, with its audit signing key open, and a path for a
 * new pack in a folder of its own.
 */
export async function sealable(
  evidence: readonly string[] = EVIDENCE,
  exports: Readonly<Partial<Record<ExportName, string>>> = EXPORTS,
) {
  const audited = await auditedEngagement(3);
  const { store, session } = audited;
  const root = unwrap(session.rootKey());
  const signer = unwrap(await openAuditSigningKey(root, audited.engagementId, audited.signingKey));
  for (const text of evidence) {
    const bytes = new TextEncoder().encode(text);
    const record = {
      ...evidenceRecord(),
      sha256: sha256Of(bytes).toHex(),
      sizeBytes: bytes.length,
    };
    unwrap(
      await store.writeEvidence(
        record.blobId,
        (async function* () {
          yield bytes;
        })(),
      ),
    );
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, record));
  }
  for (const [name, text] of Object.entries(exports)) {
    unwrap(await store.writeExport(ExportName.parse(name), new TextEncoder().encode(text)));
  }
  const out = join(await tempDataRoot(), "pack");
  const input = { store, log: audited.log, signer, out, clock: fixedClock(SEALED_AT) };
  return { ...audited, signer, out, input };
}
