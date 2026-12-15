import { describe, expect, test } from "bun:test";
import { readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BlobId, type BlobId as BlobIdType } from "@aa/core";
import { FILE_CHUNK_BYTES } from "@aa/crypto";
import { openStore } from "#src/index.ts";
import {
  bytesSource,
  collectingSink,
  errorCode,
  evidenceRef,
  newStore,
  unwrap,
} from "./support/session.ts";

const posix = process.platform !== "win32";
const synthetic = (bytes: number) => Buffer.from(Array.from({ length: bytes }, (_, i) => i % 251));

async function* failingSource(): AsyncGenerator<Uint8Array> {
  yield synthetic(FILE_CHUNK_BYTES + 10);
  throw new Error("source failed");
}

describe("evidence blobs", () => {
  test("round-trip across several chunks, written 0600 as evidence/<blob-id>.enc", async () => {
    const { store } = await newStore();
    const blobId = BlobId.generate();
    const content = synthetic(3 * FILE_CHUNK_BYTES + 17);
    unwrap(
      await store.writeEvidence(
        blobId,
        bytesSource(content.subarray(0, 1000), content.subarray(1000)),
      ),
    );
    const read = collectingSink();
    unwrap(await store.readEvidence(evidenceRef(blobId, content), read.sink));
    expect(read.bytes().equals(content)).toBe(true);
    const files = await readdir(store.paths.evidence);
    expect(files).toEqual([`${blobId}.enc`]);
    if (posix)
      expect((await stat(join(store.paths.evidence, `${blobId}.enc`))).mode & 0o777).toBe(0o600);
    unwrap(await store.removeEvidence(blobId));
    expect(await readdir(store.paths.evidence)).toEqual([]);
    unwrap(await store.close());
  });

  test("a failed write leaves neither the blob nor a partial file", async () => {
    const { store } = await newStore();
    const blobId = BlobId.generate();
    expect(errorCode(await store.writeEvidence(blobId, failingSource()))).toBe("INTERNAL_IO");
    expect(await readdir(store.paths.evidence)).toEqual([]);
    unwrap(await store.close());
  });

  test("a changed or cut blob fails to read and is never reported complete", async () => {
    const { store } = await newStore();
    const blobId = BlobId.generate();
    unwrap(await store.writeEvidence(blobId, bytesSource(synthetic(2 * FILE_CHUNK_BYTES))));
    const path = join(store.paths.evidence, `${blobId}.enc`);
    const sealed = Buffer.from(await Bun.file(path).bytes());
    await writeFile(path, sealed.subarray(0, sealed.length - 100));
    expect(errorCode(await store.readEvidence(evidenceRef(blobId), () => {}))).toBe(
      "SECURITY_DECRYPT_FAILED",
    );
    sealed[sealed.length - 1] = (sealed[sealed.length - 1] ?? 0) ^ 1;
    await writeFile(path, sealed);
    expect(errorCode(await store.readEvidence(evidenceRef(blobId), () => {}))).toBe(
      "SECURITY_DECRYPT_FAILED",
    );
    unwrap(await store.close());
  });

  test("a blob renamed to another blob id does not open under that id's key", async () => {
    const { store } = await newStore();
    const [a, b] = [BlobId.generate(), BlobId.generate()];
    unwrap(await store.writeEvidence(a, bytesSource(synthetic(100))));
    const bytes = await Bun.file(join(store.paths.evidence, `${a}.enc`)).bytes();
    await writeFile(join(store.paths.evidence, `${b}.enc`), bytes);
    expect(errorCode(await store.readEvidence(evidenceRef(b), () => {}))).toBe(
      "SECURITY_DECRYPT_FAILED",
    );
    unwrap(await store.close());
  });

  test("a missing blob is INTERNAL_IO; a malformed blob id is refused before any key or path", async () => {
    const { store } = await newStore();
    expect(errorCode(await store.readEvidence(evidenceRef(BlobId.generate()), () => {}))).toBe(
      "INTERNAL_IO",
    );
    const bad = "../../db" as BlobIdType;
    expect(errorCode(await store.readEvidence(evidenceRef(bad), () => {}))).toBe(
      "USER_INVALID_ARGUMENT",
    );
    expect(errorCode(await store.writeEvidence(bad, bytesSource()))).toBe("USER_INVALID_ARGUMENT");
    expect(errorCode(await store.removeEvidence(bad))).toBe("USER_INVALID_ARGUMENT");
    unwrap(await store.close());
  });

  test("a copy whose content is not the file's SHA-256 is SECURITY_TAMPER_DETECTED", async () => {
    const { store } = await newStore();
    const blobId = BlobId.generate();
    unwrap(await store.writeEvidence(blobId, bytesSource(synthetic(300))));
    const other = evidenceRef(blobId, synthetic(301));
    expect(errorCode(await store.readEvidence(other, () => {}))).toBe("SECURITY_TAMPER_DETECTED");
    const malformed = { blobId, sha256: "not a digest" };
    expect(errorCode(await store.readEvidence(malformed, () => {}))).toBe("USER_INVALID_ARGUMENT");
    unwrap(await store.close());
  });

  test("another writer's partial file is left alone when this write finds it", async () => {
    const { store } = await newStore();
    const blobId = BlobId.generate();
    const partial = join(store.paths.evidence, `${blobId}.enc.partial`);
    await writeFile(partial, "another writer's ciphertext");
    expect(errorCode(await store.writeEvidence(blobId, bytesSource(synthetic(10))))).toBe(
      "INTERNAL_IO",
    );
    expect(await Bun.file(partial).text()).toBe("another writer's ciphertext");
    unwrap(await store.close());
  });

  test("the sink's chunk is zeroised once the sink returns", async () => {
    const { store } = await newStore();
    const blobId = BlobId.generate();
    const content = synthetic(500).fill(9);
    unwrap(await store.writeEvidence(blobId, bytesSource(content)));
    const seen: Uint8Array[] = [];
    unwrap(
      await store.readEvidence(evidenceRef(blobId, content), (chunk) => void seen.push(chunk)),
    );
    expect(seen.every((chunk) => chunk.every((byte) => byte === 0))).toBe(true);
    unwrap(await store.close());
  });
});

describe("temp files", () => {
  test("round-trip inside tmp/, refuse a second write and remove cleanly", async () => {
    const { store } = await newStore();
    const temp = store.tempFile();
    const content = synthetic(FILE_CHUNK_BYTES + 3);
    unwrap(await temp.write(bytesSource(content)));
    expect(errorCode(await temp.write(bytesSource(content)))).toBe("USER_CONFLICT");
    const read = collectingSink();
    unwrap(await temp.read(read.sink));
    expect(read.bytes().equals(content)).toBe(true);
    expect(await readdir(store.paths.temp)).toHaveLength(1);
    await temp.remove();
    await temp.remove();
    expect(await readdir(store.paths.temp)).toEqual([]);
    unwrap(await store.close());
  });

  test("close empties tmp/, and open clears what a crashed run left there", async () => {
    const { store, session } = await newStore();
    unwrap(await store.tempFile().write(bytesSource(synthetic(10))));
    unwrap(await store.close());
    expect(await readdir(store.paths.temp)).toEqual([]);
    await writeFile(join(store.paths.temp, `${BlobId.generate()}.enc`), synthetic(64));
    const reopened = unwrap(await openStore(dirname(dirname(store.paths.root)), session));
    expect(await readdir(store.paths.temp)).toEqual([]);
    unwrap(await reopened.close());
  });
});
