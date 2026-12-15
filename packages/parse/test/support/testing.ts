/**
 * Test support other workspaces may use (`@aa/parse/testing`): the golden fixtures and the
 * fuzzing arbitraries, so the sandbox tests in apps/cli fuzz the same inputs. Never imported by
 * product code, so none of it reaches the binary.
 */
export {
  FIXTURES,
  type Fixture,
  goldenPath,
  PDF_UNAWAITED_PREFETCH,
  readFixture,
} from "./fixtures.ts";
export { fuzzInputs } from "./mutate.ts";
