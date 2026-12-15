/**
 * Overwrites each buffer with zeros (BUILD-SPEC, Runtime rules: key buffers are zeroed when
 * dropped). Best effort only: JavaScript gives no control over copies the engine or the garbage
 * collector made earlier, strings (such as a passphrase) cannot be overwritten, and key bytes held
 * inside a non-extractable `CryptoKey` are out of reach. Call it as soon as secret bytes are no
 * longer needed, on every path.
 */
export function zeroise(...buffers: readonly Uint8Array[]): void {
  for (const buffer of buffers) buffer.fill(0);
}
