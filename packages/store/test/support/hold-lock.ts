/**
 * Takes one engagement's single-instance lock in a plain Bun process, prints "held" (or the error
 * code) and keeps the lock until it is killed: the second process for instance-lock.test.ts.
 * Arguments: the data root and the engagement id. All data is synthetic.
 */
import { lockEngagementInstance } from "#src/instance-lock.ts";

const [dataRoot = "", engagementId = ""] = process.argv.slice(2);
const lock = lockEngagementInstance(dataRoot, engagementId);
process.stdout.write(lock.ok ? "held\n" : `${lock.error.code}\n`);
// The timer keeps the process alive and, by naming `lock`, keeps the connection from being freed.
if (lock.ok) setInterval(() => lock, 60_000);
