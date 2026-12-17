import { describe, expect, test } from "bun:test";
import { readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BlobId } from "@aa/core";
import { scanForCanaries } from "./support/canary.ts";
import { errorCode, newStore, unwrap } from "./support/session.ts";

/** Synthetic export content only (guardrail 6). */
const CANARY = "Canaryp6t1storedexport";
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array) => new TextDecoder().decode(data);

describe("encrypted exports (BUILD-SPEC: exports/ stays encrypted until aa export --out)", () => {
  test("round-trip by name, each the newest version, sorted by name", async () => {
    const { store } = await newStore();
    unwrap(await store.writeExport("controls-matrix.xlsx", bytes(`${CANARY} xlsx 1`)));
    unwrap(await store.writeExport("controls-matrix.csv", bytes(`${CANARY} csv`)));
    unwrap(await store.writeExport("controls-matrix.xlsx", bytes(`${CANARY} xlsx 2`)));
    const read = unwrap(await store.readExports());
    expect(read.map((each) => [each.name, text(each.bytes)])).toEqual([
      ["controls-matrix.csv", `${CANARY} csv`],
      ["controls-matrix.xlsx", `${CANARY} xlsx 2`],
    ]);
    unwrap(await store.close());
  });

  test("a new version replaces the old one; the folder shows only random names", async () => {
    const { store } = await newStore();
    unwrap(await store.writeExport("controls-matrix.csv", bytes(`${CANARY} one`)));
    unwrap(await store.writeExport("controls-matrix.csv", bytes(`${CANARY} two`)));
    const names = await readdir(store.paths.exports);
    expect(names).toHaveLength(1);
    expect(BlobId.safeParse(names[0]?.replace(/\.enc$/, "")).success).toBe(true);
    const { hits } = await scanForCanaries(store.paths.root, [CANARY, "controls-matrix"]);
    expect(hits).toEqual([]);
    unwrap(await store.close());
  });

  test("an empty folder holds no exports, and a write that never finished is skipped", async () => {
    const { store } = await newStore();
    expect(unwrap(await store.readExports())).toEqual([]);
    await writeFile(join(store.paths.exports, `${BlobId.generate()}.enc.partial`), "half");
    expect(unwrap(await store.readExports())).toEqual([]);
    unwrap(await store.close());
  });

  test("a file the store did not write is refused as tampering", async () => {
    const { store } = await newStore();
    await writeFile(join(store.paths.exports, "controls-matrix.xlsx"), "planted");
    expect(errorCode(await store.readExports())).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await store.close());
  });

  test("a changed copy does not decrypt", async () => {
    const { store } = await newStore();
    unwrap(await store.writeExport("controls-matrix.csv", bytes(`${CANARY} csv`)));
    const [name] = await readdir(store.paths.exports);
    const path = join(store.paths.exports, name ?? "");
    const sealed = await Bun.file(path).bytes();
    sealed[sealed.length - 1] = (sealed.at(-1) ?? 0) ^ 1;
    await writeFile(path, sealed);
    expect(errorCode(await store.readExports())).toBe("SECURITY_DECRYPT_FAILED");
    unwrap(await store.close());
  });

  test("a copy moved to another name does not decrypt (its key is its name's)", async () => {
    const { store } = await newStore();
    unwrap(await store.writeExport("controls-matrix.csv", bytes(`${CANARY} csv`)));
    const [name] = await readdir(store.paths.exports);
    const path = join(store.paths.exports, name ?? "");
    await rename(path, join(store.paths.exports, `${BlobId.generate()}.enc`));
    expect(errorCode(await store.readExports())).toBe("SECURITY_DECRYPT_FAILED");
    unwrap(await store.close());
  });

  test("nothing is read or written while the session is locked", async () => {
    const { store, session } = await newStore();
    unwrap(await store.writeExport("controls-matrix.csv", bytes("synthetic")));
    session.lock();
    expect(errorCode(await store.readExports())).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await store.writeExport("controls-matrix.csv", bytes("x")))).toBe(
      "USER_ENGAGEMENT_LOCKED",
    );
  });
});
