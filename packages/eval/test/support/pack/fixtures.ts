import { join, resolve } from "node:path";

/** Where the pack and its labels are committed: `packages/eval/fixtures`. */
export const FIXTURES_DIR = resolve(import.meta.dir, "..", "..", "..", "fixtures");
export const PACK_DIR = join(FIXTURES_DIR, "pack");
export const LABELS_DIR = join(FIXTURES_DIR, "labels");
/** Example runs for the metrics harness, and the reports it must make of them. */
export const RUNS_DIR = join(FIXTURES_DIR, "runs");
export const GOLDEN_DIR = join(FIXTURES_DIR, "golden");
