import { Database } from "bun:sqlite";
import { chmodSync, closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { aaError, EngagementId, err, ok, type Result } from "@aa/core";
import { ioError } from "#src/io-error.ts";
import { FILE_MODE, FOLDER_MODE } from "#src/layout.ts";

/** An engagement held by this process until `release` (or exit, or a crash). */
export interface InstanceLock {
  /** Drops the lock; a second call does nothing. */
  release(): void;
}

const HELD_ELSEWHERE = aaError("USER_CONFLICT", "The engagement is open in another aa process");
const BAD_ENGAGEMENT_ID = aaError("USER_INVALID_ARGUMENT", "Engagement id is invalid");
const lockFailed = ioError("Locking the engagement for this process failed");

/**
 * `<data-root>/locks/<engagement-id>.lock`: outside the engagement folder, so `aa destroy` can
 * remove that folder while the lock is held (Windows refuses to remove an open file). The file is
 * never removed: removing a lock file while another process waits on it would split the lock.
 */
export function instanceLockPath(dataRoot: string, engagementId: string): Result<string> {
  if (!EngagementId.safeParse(engagementId).success) return err(BAD_ENGAGEMENT_ID);
  return ok(join(dataRoot, "locks", `${engagementId}.lock`));
}

const isBusy = (cause: unknown): boolean => {
  const { code, message } = (cause ?? {}) as { code?: unknown; message?: unknown };
  if (typeof code === "string") return code.startsWith("SQLITE_BUSY");
  return typeof message === "string" && message.includes("database is locked");
};

function createPrivate(path: string): void {
  mkdirSync(join(path, ".."), { recursive: true, mode: FOLDER_MODE });
  closeSync(openSync(path, "a", FILE_MODE));
  if (process.platform !== "win32") chmodSync(path, FILE_MODE);
}

/**
 * Takes the single-instance lock of one engagement (issue #103): the audit log assumes one writer,
 * so a second `aa` on the same engagement must stop before it opens the store or the log.
 *
 * The lock is an OS file lock, not a PID file that can go stale: the lock file is an empty SQLite
 * database, and `BEGIN EXCLUSIVE` takes SQLite's own exclusive lock on it (fcntl on POSIX,
 * LockFileEx on Windows). The transaction is never committed, so the lock is held until the
 * connection closes: a committed transaction that wrote nothing could leave the file unlocked.
 * The operating system drops it when the process exits or crashes. With no busy timeout, a second
 * process fails at once with SQLITE_BUSY, which is USER_CONFLICT.
 */
export function lockEngagementInstance(
  dataRoot: string,
  engagementId: string,
): Result<InstanceLock> {
  const path = instanceLockPath(dataRoot, engagementId);
  if (!path.ok) return path;
  let db: Database | undefined;
  try {
    createPrivate(path.value);
    db = new Database(path.value, { readwrite: true, create: false, strict: true });
    db.exec("PRAGMA busy_timeout = 0");
    db.exec("PRAGMA locking_mode = EXCLUSIVE");
    // Left open on purpose: closing the connection rolls it back and drops the lock.
    db.exec("BEGIN EXCLUSIVE");
  } catch (cause) {
    db?.close();
    return err(isBusy(cause) ? HELD_ELSEWHERE : lockFailed(cause));
  }
  let held: Database | null = db;
  return ok({
    release: () => {
      held?.close();
      held = null;
    },
  });
}
