import { describe, expect, test } from "bun:test";
import { BlobId } from "@aa/core";
import { columnAssociatedData } from "#src/ad.ts";
import { seal } from "#src/aead.ts";
import { deriveFileKey, type FileKey, fileKeyLabel } from "#src/file-key.ts";
import { aeadKeyLabel, deriveAeadKey, importRootKey } from "#src/kdf.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { randomBytes } from "#src/random.ts";
import { unwrap, utf8 } from "./support/bytes.ts";
import { randomRoot, sameKey } from "./support/keys.ts";

describe("deriveFileKey", () => {
  test("the label is file/<blob-id>, as in the spec's key hierarchy", () => {
    const blobId = BlobId.parse("019b2c4e-8a10-7c3d-9e2f-0123456789ab");
    expect(fileKeyLabel(blobId)).toBe(`file/${blobId}`);
  });

  test("a blob id that is not a lowercase UUIDv7 is a programmer error, even when cast", () => {
    for (const blobId of [
      "",
      "019B2C4E-8A10-7C3D-9E2F-0123456789AB",
      "019b2c4e-8a10-4c3d-9e2f-0123456789ab",
      "019b2c4e-8a10-7c3d-9e2f-0123456789ab/x",
      "../row/chunk",
    ]) {
      expect(() => fileKeyLabel(blobId as BlobId)).toThrow(TypeError);
    }
  });

  test("is deterministic per engagement and blob, and differs between blobs and engagements", async () => {
    const bytes = randomBytes(KEY_BYTES);
    const root = unwrap(await importRootKey(bytes));
    const again = unwrap(await importRootKey(bytes.slice()));
    const [blob, otherBlob] = [BlobId.generate(), BlobId.generate()];
    const key = unwrap(await deriveFileKey(root, blob));
    expect(await sameKey(key, unwrap(await deriveFileKey(again, blob)))).toBe(true);
    expect(await sameKey(key, unwrap(await deriveFileKey(root, otherBlob)))).toBe(false);
    expect(await sameKey(key, unwrap(await deriveFileKey(await randomRoot(), blob)))).toBe(false);
  });

  test("differs from every AEAD subkey, and cannot be passed to seal", async () => {
    const root = await randomRoot();
    const key: FileKey = unwrap(await deriveFileKey(root, BlobId.generate()));
    for (const label of [aeadKeyLabel.vectors, aeadKeyLabel.row("chunk")]) {
      expect(await sameKey(key, unwrap(await deriveAeadKey(root, label)))).toBe(false);
    }
    const ad = columnAssociatedData({
      table: "chunk",
      column: "text",
      rowId: "1",
      schemaVersion: 1,
    });
    // @ts-expect-error A file key is used only with STREAM's structured nonces.
    const sealWithFileKey = () => seal(key, utf8("x"), ad);
    expect(sealWithFileKey).toBeFunction();
  });
});
