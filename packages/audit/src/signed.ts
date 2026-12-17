import { importVerifyKey, verify } from "@aa/crypto";

/** What checking a signed document's key and signature found. */
export type SignatureCheck =
  | { readonly ok: true; readonly publicKey: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly kind: "public_key_mismatch" | "signature_invalid" };

/**
 * Checks a signed document's Ed25519 signature (base64) over `message` with the public key it
 * names (base64): that key must be `pinned` when one is given. Without a pin the document's own
 * key is used, which proves the document intact but not who signed it: compare the key's
 * fingerprint with a recorded copy.
 */
export async function checkSignature(
  publicKeyBase64: string,
  message: Uint8Array<ArrayBuffer>,
  signatureBase64: string,
  pinned: Uint8Array | undefined,
): Promise<SignatureCheck> {
  const publicKey = Uint8Array.fromBase64(publicKeyBase64);
  if (pinned !== undefined && publicKey.toHex() !== pinned.toHex()) {
    return { ok: false, kind: "public_key_mismatch" };
  }
  const key = await importVerifyKey(publicKey);
  const verified = key.ok
    ? await verify(key.value, message, Uint8Array.fromBase64(signatureBase64))
    : key;
  return verified.ok ? { ok: true, publicKey } : { ok: false, kind: "signature_invalid" };
}

/** A signed document's file text: one indented JSON document and a newline. */
export const documentText = (document: object): string => `${JSON.stringify(document, null, 2)}\n`;
