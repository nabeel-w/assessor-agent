/**
 * A sandbox parent in a process of its own, for the stderr test: runs the `stderr-canary` worker
 * through the real runner and prints only whether the parse failed. Started as
 * `bun stderr-parent.ts <canary>`.
 */
import { runHostile } from "./run-hostile.ts";

const [, , canary = ""] = process.argv;
const result = await runHostile("stderr-canary", {}, undefined, [canary]);
process.stdout.write(result.ok ? "parsed\n" : `failed ${result.error.code}\n`);
