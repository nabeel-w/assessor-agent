import {
  aaError,
  map,
  parseJson,
  type Result,
  SEAL_MANIFEST_FORMAT_VERSION,
  SealManifest,
  type SealProblemKind,
} from "@aa/core";
import { type AuditSigner, sign } from "@aa/crypto";
import { encodeFields } from "#src/canonical.ts";
import { checkSignature, documentText } from "#src/signed.ts";

/**
 * The signed manifest of a sealed pack (`aa seal`, FR-36), signed with the engagement's audit key
 * over the canonical encoding of every field but the signature, under a tag of its own, so it
 * can never pass as a chain seal or a destruction record, nor they as it. Each list is encoded
 * with its length first, so no entry can move between the evidence and the files.
 */

const MANIFEST_TAG = "aa1-seal-manifest";
const MALFORMED = aaError("SECURITY_TAMPER_DETECTED", "The seal manifest is malformed");

type ManifestBody = Omit<SealManifest, "signature">;

/** What the caller states; the format version and the public key are the signer's. */
export type ManifestFacts = Omit<ManifestBody, "formatVersion" | "publicKey">;

const message = (body: ManifestBody): Uint8Array<ArrayBuffer> =>
  encodeFields([
    MANIFEST_TAG,
    body.formatVersion,
    body.engagementId,
    body.sealedAt,
    body.audit.entries,
    body.audit.head,
    body.evidence.length,
    ...body.evidence.flatMap((file) => [file.fileId, file.sha256, file.sizeBytes]),
    body.files.length,
    ...body.files.flatMap((file) => [file.path, file.sha256, file.sizeBytes]),
    body.publicKey,
  ]);

/** Signs a pack's manifest with the engagement's audit key, while it is unlocked. */
export async function signSealManifest(
  signer: AuditSigner,
  facts: ManifestFacts,
): Promise<Result<SealManifest>> {
  const body: ManifestBody = {
    formatVersion: SEAL_MANIFEST_FORMAT_VERSION,
    ...facts,
    publicKey: signer.publicKey.toBase64(),
  };
  const signature = await sign(signer.key, message(body));
  return map(signature, (bytes) => ({ ...body, signature: bytes.toBase64() }));
}

/** The manifest file's text. */
export const sealManifestText = (manifest: SealManifest): string => documentText(manifest);

/** A manifest whose signature verified, or why it did not. */
export type ManifestCheck =
  | {
      readonly ok: true;
      readonly manifest: SealManifest;
      readonly publicKey: Uint8Array<ArrayBuffer>;
    }
  | { readonly ok: false; readonly kind: SealProblemKind };

/**
 * Checks a manifest's text offline: well formed, made with the pinned public key when one is
 * given, signed by its key, and byte for byte the text `sealManifestText` writes. Without a pin,
 * only that the manifest is intact (signed.ts).
 */
export async function checkSealManifest(
  text: string,
  pinned: Uint8Array | undefined,
): Promise<ManifestCheck> {
  const parsed = parseJson(SealManifest, text, () => MALFORMED);
  if (!parsed.ok) return { ok: false, kind: "manifest_malformed" };
  const { signature, ...body } = parsed.value;
  const checked = await checkSignature(body.publicKey, message(body), signature, pinned);
  if (!checked.ok) return checked;
  // The signature covers the fields, not the bytes: the text must also be exactly as written,
  // so a change the JSON parser ignores (a newline turned into a tab) is still caught.
  if (text !== sealManifestText(parsed.value)) return { ok: false, kind: "manifest_malformed" };
  return { ok: true, manifest: parsed.value, publicKey: checked.publicKey };
}
