import { afterAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { buildConfig, outfile } from "#src/command.ts";
import { DEVTOOLS_MODULE, STUB_NAMESPACE, stubReactDevtools } from "#src/plugins.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
/** An Ink entry with top-level await, standing in for the CLI once it renders with Ink. */
const FIXTURE = join(import.meta.dir, "fixtures", "ink-entry.tsx");
const OUT_DIR = `dist/test-build-${Bun.randomUUIDv7()}`;
const BINARY = join(ROOT, outfile("host", OUT_DIR));
const COMPILE_TIMEOUT = 120_000;

/** The product's build options for this machine, with the fixture as the only entry. */
const fixtureConfig = (): Bun.BuildConfig => ({
  ...buildConfig("host", ROOT, OUT_DIR),
  entrypoints: [FIXTURE],
});

/** The build's error messages, or none when it succeeds. */
async function buildErrors(config: Bun.BuildConfig): Promise<string[]> {
  try {
    const result = await Bun.build(config);
    return result.success ? [] : result.logs.map(String);
  } catch (error) {
    return error instanceof AggregateError ? error.errors.map(String) : [String(error)];
  }
}

afterAll(() => rm(join(ROOT, OUT_DIR), { recursive: true, force: true }));

describe("the product build compiles an Ink entry (#77 items 1 and 2)", () => {
  test(
    "the binary runs, and holds a stand-in for react-devtools-core, not the package",
    async () => {
      expect(await buildErrors(fixtureConfig())).toEqual([]);
      const run = Bun.spawnSync([BINARY], { env: {}, stderr: "pipe" });
      expect(new TextDecoder().decode(run.stdout)).toBe("ink rendered\n");
      expect(run.exitCode).toBe(0);
      const { sources } = (await Bun.file(`${BINARY}.map`).json()) as { sources: string[] };
      expect(sources).toContain(`${STUB_NAMESPACE}:${DEVTOOLS_MODULE}`);
      expect(sources.filter((source) => source.includes(`/${DEVTOOLS_MODULE}/`))).toEqual([]);
      const binary = await Bun.file(BINARY).text();
      expect(binary).not.toContain(`node_modules/${DEVTOOLS_MODULE}`);
    },
    COMPILE_TIMEOUT,
  );

  test(
    "without the stub, react-devtools-core does not resolve",
    async () => {
      const config = fixtureConfig();
      const plugins = (config.plugins ?? []).filter((plugin) => plugin !== stubReactDevtools);
      const errors = await buildErrors({ ...config, plugins });
      expect(errors.join("\n")).toContain(`Could not resolve: "${DEVTOOLS_MODULE}"`);
    },
    COMPILE_TIMEOUT,
  );

  test(
    "without ESM output, bytecode rejects the top-level await",
    async () => {
      const { format: _esm, ...config } = fixtureConfig();
      const errors = await buildErrors(config);
      expect(errors.join("\n")).toContain('"await" can only be used inside an "async" function');
    },
    COMPILE_TIMEOUT,
  );
});
