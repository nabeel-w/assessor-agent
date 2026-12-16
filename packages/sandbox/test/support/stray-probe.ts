/**
 * Runs `failOnStrayRejection` and `watchStrayRejections` in a plain Bun process and prints what
 * each case gave as one JSON object. `bun test` reports an unhandled rejection as its own failure
 * without calling `process.on("unhandledRejection")` listeners, so these cases cannot run inside
 * it; stray-rejections.test.ts starts this file instead, once per mode, because what the watch
 * has seen never resets. All data is synthetic.
 */
import { aaError, ok, type Result } from "@aa/core";
import {
  failOnStrayRejection,
  nextMacrotask,
  watchStrayRejections,
} from "#src/stray-rejections.ts";

const FAILED = aaError("INTERNAL_PARSE_FAILED", "synthetic failure");
const stray = () => Promise.reject(new Error("synthetic stray rejection"));
const code = (result: Result<string>) => (result.ok ? result.value : result.error.code);
const scoped = async (work: () => Promise<Result<string>>) =>
  code(await failOnStrayRejection(work, FAILED));

async function scopes(): Promise<Record<string, unknown>> {
  const report: Record<string, unknown> = {
    listenersBefore: process.listenerCount("unhandledRejection"),
    clean: await scoped(async () => ok("ok")),
    sameTick: await scoped(() => {
      stray();
      return Promise.resolve(ok("ok"));
    }),
    midWork: await scoped(async () => {
      stray();
      await Bun.sleep(5);
      return ok("ok");
    }),
    throws: await scoped(async () => {
      throw new Error("synthetic throw");
    }),
    throwsSynchronously: await scoped(() => {
      throw new Error("synthetic synchronous throw");
    }),
    siblingAfterStray: await scoped(async () => ok("ok")),
    listenersAfterScopes: process.listenerCount("unhandledRejection"),
  };
  const seen = watchStrayRejections();
  report.laterTimer = await scoped(async () => {
    setTimeout(stray, 50);
    return ok("ok");
  });
  report.seenBeforeTimer = seen();
  await Bun.sleep(100);
  report.seenAfterTimer = seen();
  stray();
  await nextMacrotask();
  report.seenOutside = seen();
  return report;
}

/**
 * Work with no scope of its own leaves a rejection in its last tick, and a scope is opened in the
 * same macrotask, as the tree walk does when the next entry is a PDF: the rejection is the
 * earlier work's, so it fails the whole job and not the scope.
 */
async function strayBeforeScope(): Promise<Record<string, unknown>> {
  const seen = watchStrayRejections();
  const unscoped = async () => {
    stray();
    return ok("unscoped");
  };
  const report: Record<string, unknown> = { unscoped: code(await unscoped()) };
  report.scope = await scoped(async () => ok("ok"));
  report.seenOutside = seen();
  return report;
}

const MODES: Record<string, () => Promise<Record<string, unknown>>> = {
  scopes,
  "stray-before-scope": strayBeforeScope,
};
const mode = MODES[process.argv[2] ?? ""];
if (mode === undefined) process.exit(64);
process.stdout.write(JSON.stringify(await mode()));
