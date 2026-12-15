import { describe, expect, test } from "bun:test";
import { BlobId } from "@aa/core";
import { storeKeys } from "#src/keys.ts";
import { openStore } from "#src/store.ts";
import { ENGAGEMENT_TABLE } from "#src/tables.ts";
import { engagementRecord } from "./support/records.ts";
import {
  bytesSource,
  errorCode,
  newSession,
  newStore,
  reusableSession,
  tempDataRoot,
  unwrap,
} from "./support/session.ts";

describe("store keys", () => {
  test("a row key is derived once per table and then reused", async () => {
    const { session } = await reusableSession();
    const keys = storeKeys(session);
    const first = unwrap(await keys.rowKey("chunks"));
    expect(unwrap(await keys.rowKey("chunks"))).toBe(first);
    expect(unwrap(await keys.rowKey("evidence_files"))).not.toBe(first);
  });

  test("locking drops every cached key: the next use derives afresh (issue #93)", async () => {
    const { session, fireLock } = await reusableSession();
    const keys = storeKeys(session);
    const row = unwrap(await keys.rowKey("chunks"));
    fireLock();
    expect(unwrap(await keys.rowKey("chunks"))).not.toBe(row);
  });

  test("locking drops the temp-file root: a temp file no longer opens even with DK at hand", async () => {
    const { session, fireLock } = await reusableSession();
    const store = unwrap(await openStore(await tempDataRoot(), session));
    const temp = store.tempFile();
    unwrap(await temp.write(bytesSource(new TextEncoder().encode("synthetic scratch"))));
    unwrap(await temp.read(() => {}));
    fireLock();
    expect(errorCode(await temp.read(() => {}))).toBe("SECURITY_DECRYPT_FAILED");
    unwrap(await store.close());
  });

  test("a temp file written before a lock cannot be read after it", async () => {
    const { store, session } = await newStore();
    const temp = store.tempFile();
    unwrap(await temp.write(bytesSource(new TextEncoder().encode("synthetic scratch"))));
    session.lock();
    expect(errorCode(await temp.read(() => {}))).toBe("USER_ENGAGEMENT_LOCKED");
    unwrap(await store.close());
  });

  test("a locked session gives no key of any kind", async () => {
    const session = await newSession();
    const keys = storeKeys(session);
    unwrap(await keys.rowKey("chunks"));
    session.lock();
    expect(errorCode(await keys.rowKey("chunks"))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await keys.fileKey(BlobId.generate()))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await keys.tempFileKey(BlobId.generate()))).toBe("USER_ENGAGEMENT_LOCKED");
  });

  test("dispose stops listening for the lock", async () => {
    const { session, listeners } = await reusableSession();
    const keys = storeKeys(session);
    expect(listeners.size).toBe(1);
    keys.dispose();
    expect(listeners.size).toBe(0);
  });

  test("a store refuses rows once its session is locked", async () => {
    const { store, session } = await newStore();
    const record = engagementRecord("Synthetic Pty Ltd", session.engagementId);
    unwrap(await store.insert(ENGAGEMENT_TABLE, record));
    session.lock();
    expect(errorCode(await store.insert(ENGAGEMENT_TABLE, record))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await store.get(ENGAGEMENT_TABLE, record.id))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(store.remove(ENGAGEMENT_TABLE, record.id))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(store.checkpoint())).toBe("USER_ENGAGEMENT_LOCKED");
    const blobId = BlobId.generate();
    expect(errorCode(await store.removeEvidence(blobId))).toBe("USER_ENGAGEMENT_LOCKED");
    unwrap(await store.close());
  });

  test("after close every method is INTERNAL_UNEXPECTED, removal and checkpoint included", async () => {
    const { store, session } = await newStore();
    const record = engagementRecord("Synthetic Pty Ltd", session.engagementId);
    unwrap(await store.insert(ENGAGEMENT_TABLE, record));
    unwrap(await store.close());
    expect(errorCode(await store.get(ENGAGEMENT_TABLE, record.id))).toBe("INTERNAL_UNEXPECTED");
    expect(errorCode(store.remove(ENGAGEMENT_TABLE, record.id))).toBe("INTERNAL_UNEXPECTED");
    expect(errorCode(store.checkpoint())).toBe("INTERNAL_UNEXPECTED");
    expect(errorCode(await store.removeEvidence(BlobId.generate()))).toBe("INTERNAL_UNEXPECTED");
    expect(errorCode(await store.writeEvidence(BlobId.generate(), bytesSource()))).toBe(
      "INTERNAL_UNEXPECTED",
    );
  });

  test("a temp file write refused while locked can be tried again once unlocked", async () => {
    const { session, setLocked } = await reusableSession();
    const store = unwrap(await openStore(await tempDataRoot(), session));
    const temp = store.tempFile();
    const content = new TextEncoder().encode("synthetic scratch");
    setLocked(true);
    expect(errorCode(await temp.write(bytesSource(content)))).toBe("USER_ENGAGEMENT_LOCKED");
    setLocked(false);
    unwrap(await temp.write(bytesSource(content)));
    expect(errorCode(await temp.write(bytesSource(content)))).toBe("USER_CONFLICT");
    unwrap(await store.close());
  });
});
