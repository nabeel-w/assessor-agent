import { join } from "node:path";
import { FIXTURES_DIR } from "#src/pack.ts";

/** Where the pack and its labels are committed: `packages/eval/fixtures`. */
export { FIXTURES_DIR, LABELS_DIR, PACK_DIR } from "#src/pack.ts";
/** Example runs for the metrics harness, and the reports it must make of them. */
export const RUNS_DIR = join(FIXTURES_DIR, "runs");
export const GOLDEN_DIR = join(FIXTURES_DIR, "golden");
