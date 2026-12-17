import type { AssetReader } from "@aa/assets";
import type { DigestPort } from "@aa/core";

/**
 * Where ISM releases are read from: the bundled files, and the digest every OSCAL file is checked
 * with against its manifest before it is parsed (FR-2). The digest is injected (`@aa/crypto` in
 * the binary), so this package needs no crypto of its own.
 */
export interface IsmSource {
  readonly assets: AssetReader;
  readonly digest: DigestPort;
}
