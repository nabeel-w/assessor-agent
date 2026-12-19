import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { EngagementId } from "@aa/core";
import { instanceLockPath, lockEngagementInstance } from "#src/instance-lock.ts";
import { errorCode, tempDataRoot, unwrap } from "./support/session.ts";

const HOLDER = join(import.meta.dir, "support", "hold-lock.ts");
const ID = EngagementId.generate();
const OTHER = EngagementId.generate();

const children: ReturnType<typeof Bun.spawn>[] = [];
afterEach(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
});

/** Starts a second process that takes the lock, and resolves with the first line it printed. */
async function holdInOtherProcess(dataRoot: string, id: string): Promise<string> {
  const child = Bun.spawn([process.execPath, HOLDER, dataRoot, id], { stdout: "pipe" });
  children.push(child);
  const reader = child.stdout.getReader();
  let text = "";
  while (!text.includes("\n")) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  reader.releaseLock();
  return text.trim();
}

test("a second process cannot open an engagement another aa process holds", async () => {
  const dataRoot = await tempDataRoot();
  expect(await holdInOtherProcess(dataRoot, ID)).toBe("held");
  const second = lockEngagementInstance(dataRoot, ID);
  expect(errorCode(second)).toBe("USER_CONFLICT");
  expect(second.ok ? "" : second.error.message).toBe(
    "The engagement is open in another aa process",
  );
  // Another engagement in the same data root is not held.
  unwrap(lockEngagementInstance(dataRoot, OTHER)).release();
});

test("a killed holder leaves no lock behind", async () => {
  const dataRoot = await tempDataRoot();
  expect(await holdInOtherProcess(dataRoot, ID)).toBe("held");
  const [child] = children.splice(0);
  child?.kill("SIGKILL");
  await child?.exited;
  const lock = unwrap(lockEngagementInstance(dataRoot, ID));
  expect(await holdInOtherProcess(dataRoot, ID)).toBe("USER_CONFLICT");
  lock.release();
  lock.release();
  expect(await holdInOtherProcess(dataRoot, ID)).toBe("held");
});

test("the lock file sits outside the engagement folder and the id is checked", async () => {
  const dataRoot = await tempDataRoot();
  expect(unwrap(instanceLockPath(dataRoot, ID))).toBe(join(dataRoot, "locks", `${ID}.lock`));
  expect(errorCode(lockEngagementInstance(dataRoot, "../escape"))).toBe("USER_INVALID_ARGUMENT");
});
