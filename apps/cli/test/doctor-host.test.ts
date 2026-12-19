import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AaError, aaError, err, type KeyStorePort, memoryKeyStore } from "@aa/core";
import { checkKeychain, checkPermissions, checkSqlite } from "#src/doctor/host-checks.ts";

const failing = (error: AaError): KeyStorePort => ({
  get: async () => err(error),
  set: async () => err(error),
  delete: async () => err(error),
});

describe("keychain check", () => {
  test("a keychain that answers is ok, and nothing is written to it", async () => {
    const writes: string[] = [];
    const memory = memoryKeyStore();
    const store: KeyStorePort = {
      ...memory,
      set: (name, value) => {
        writes.push(name);
        return memory.set(name, value);
      },
    };
    expect((await checkKeychain(store, "darwin")).status).toBe("ok");
    expect(writes).toEqual([]);
  });

  test("no keychain is the headless fallback on Linux, a failure elsewhere", async () => {
    const none = memoryKeyStore({ available: false });
    expect((await checkKeychain(none, "linux")).status).toBe("skipped");
    expect((await checkKeychain(none, "darwin")).status).toBe("failed");
    expect((await checkKeychain(none, "win32")).status).toBe("failed");
  });

  test("any other keychain error fails with its code only", async () => {
    const check = await checkKeychain(failing(aaError("INTERNAL_IO", "x")), "linux");
    expect(check).toEqual({
      name: "keychain",
      status: "failed",
      detail: "keychain read failed (INTERNAL_IO)",
    });
  });

  test("shows the platform's reason for a keychain error on one line (#93)", async () => {
    const cause = new Error("Secret Service\nnot running\u001b[2J");
    const unavailable = failing(aaError("INTERNAL_KEYCHAIN_UNAVAILABLE", "x", cause));
    expect((await checkKeychain(unavailable, "darwin")).detail).toBe(
      "the OS keychain did not answer: Secret Service not running [2J",
    );
    expect((await checkKeychain(unavailable, "linux")).detail).toBe(
      "no Secret Service here: Secret Service not running [2J; each unlock asks for the passphrase",
    );
  });
});

describe("SQLite check", () => {
  test("this build's SQLite passes and names its search index", () => {
    const check = checkSqlite();
    expect(check.status).toBe("ok");
    expect(check.detail).toMatch(/^SQLite 3\.\d+\.\d+, settings and STRICT ok, /);
  });
});

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe.if(process.platform !== "win32")("permissions check", () => {
  test("a private data root passes and one others can read fails", async () => {
    const root = mkdtempSync(join(tmpdir(), "aa-doctor-perm-"));
    made.push(root);
    chmodSync(root, 0o700);
    expect((await checkPermissions(root, process.platform)).status).toBe("ok");
    chmodSync(root, 0o755);
    const wide = await checkPermissions(root, process.platform);
    expect(wide.status).toBe("failed");
    expect(wide.detail).toStartWith("1 path(s) other users can open, first .;");
    expect(wide.detail).toEndWith(`run aa doctor --fix-permissions, or chmod -R go-rwx '${root}'`);
  });

  test("--fix-permissions narrows the data root first, then checks it (#161)", async () => {
    const root = mkdtempSync(join(tmpdir(), "aa-doctor-fix-"));
    made.push(root);
    chmodSync(root, 0o755);
    writeFileSync(join(root, "engagements.toml"), "", { mode: 0o644 });
    const fixed = await checkPermissions(root, process.platform, true);
    expect(fixed).toEqual({
      name: "permissions",
      status: "ok",
      detail: "narrowed 2 path(s) to owner only; data folder private to this user",
    });
    expect(statSync(root).mode & 0o777).toBe(0o700);
    const again = await checkPermissions(root, process.platform, true);
    expect(again.detail).toBe("data folder private to this user");
  });

  test("no data root yet is ok; Windows is skipped", async () => {
    const missing = join(tmpdir(), `aa-doctor-none-${Bun.randomUUIDv7()}`);
    expect((await checkPermissions(missing, process.platform)).detail).toBe("no data folder yet");
    expect((await checkPermissions(missing, "win32")).status).toBe("skipped");
  });
});
