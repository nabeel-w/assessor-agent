/**
 * Runs `failOnStrayRejection` and `watchStrayRejections` in a plain Bun process and prints what
 * each case gave as one JSON object. `bun test` reports an unhandled rejection as its own failure
 * without calling `process.on("unhandledRejection")` listeners, so these cases cannot run inside
 * it; stray-rejections.test.ts starts this file instead. All data is synthetic.
 */
import { aaError, nextMacrotask, ok, type Result } from "#src/index.ts";
import { failOnStrayRejection, watchStrayRejections } from "#src/stray-rejections.ts";

const FAILED = aaError("INTERNAL_PARSE_FAILED", "synthetic failure");
const stray = () => Promise.reject(new Error("synthetic stray rejection"));
const code = (result: Result<string>) => (result.ok ? result.value : result.error.code);
const scoped = async (work: () => Promise<Result<string>>) =>
  code(await failOnStrayRejection(work, FAILED));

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
process.stdout.write(JSON.stringify(report));
