import type { Result } from "#src/result.ts";

/** OS keychain access for wrapped keys and API keys; implemented in packages/crypto. Refined in P1-T2. */
export interface KeyStorePort {
  get(name: string): Promise<Result<Uint8Array | null>>;
  set(name: string, secret: Uint8Array): Promise<Result<void>>;
  delete(name: string): Promise<Result<void>>;
}
