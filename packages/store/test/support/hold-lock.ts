/**
 * Takes one engagement's single-instance lock in a plain Bun process, prints "held" (or the error
 * code) and keeps the lock until it is killed: the second process for instance-lock.test.ts.
 * Arguments: the data root and the engagement id. All data is synthetic.
 */
import { lockEngagementInstance } from "#src/instance-lock.ts";

const [dataRoot = "", engagementId = ""] = process.argv.slice(2);
const lock = lockEngagementInstance(dataRoot, engagementId);
process.stdout.write(lock.ok ? "held\n" : `${lock.error.code}\n`);
if (lock.ok) setInterval(() => {}, 60_000);
