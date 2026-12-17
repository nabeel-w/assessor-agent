/**
 * SHA-256 of a file's bytes, as 64 lower-case hex characters. `@aa/crypto` implements it and
 * `apps/cli/src/wiring.ts` injects it, so packages that check a digest (such as `@aa/controls`
 * for the bundled ISM release, FR-2) stay free of crypto APIs.
 */
export interface DigestPort {
  sha256(bytes: Uint8Array): string;
}
