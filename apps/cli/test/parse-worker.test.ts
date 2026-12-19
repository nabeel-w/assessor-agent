import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { firstImport } from "@aa/core/testing";
import { parseInSandbox } from "@aa/sandbox";
import { parseWorkerCommand, SELF_ENTRY_PATH, selfParseWorkerCommand } from "#src/wiring.ts";
import { filesWithCanary } from "./canary-scan.ts";
import { BINARY, withCompiledBinary } from "./compiled-binary.ts";
import { entrySummary, parseFixture, SAMPLE_ZIP_ENTRIES } from "./parse-fixtures.ts";

const MAIN = resolve(import.meta.dir, "..", "src", "main.ts");
const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");
const CANARY = `AA-CANARY-${Bun.randomUUIDv7()}`;
const SAMPLE = new TextEncoder().encode(`synthetic line\n${CANARY}\n`);

const parseWith = (command: [string, ...string[]]) =>
  parseInSandbox({ mediaType: "text/plain", bytes: SAMPLE }, { command });

const expectParsedSample = (result: Awaited<ReturnType<typeof parseWith>>) =>
  expect(result).toEqual({
    ok: true,
    value: {
      mediaType: "text/plain",
      segments: [{ text: `synthetic line\n${CANARY}`, lineStart: 1, lineEnd: 2 }],
    },
  });

async function run(argv: string[]) {
  const child = Bun.spawn(argv, { env: {}, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, code };
}

describe("parse worker command", () => {
  test("re-executes the binary itself, or bun with the entry from source", () => {
    expect(parseWorkerCommand({ execPath: "/opt/aa/aa", entryPath: "/$bunfs/root/aa" })).toEqual([
      "/opt/aa/aa",
      "__parse",
    ]);
    expect(parseWorkerCommand({ execPath: "/usr/bin/bun", entryPath: MAIN })).toEqual([
      "/usr/bin/bun",
      MAIN,
      "__parse",
    ]);
  });

  test("takes the entry from the CLI's own folder, not from Bun.main", () => {
    expect(SELF_ENTRY_PATH).toBe(MAIN);
    expect(selfParseWorkerCommand()).toEqual([process.execPath, MAIN, "__parse"]);
  });

  test("cannot be steered through a writable Bun.main or process.execPath", () => {
    const runtime: { main: string } = Bun;
    const host: { execPath: string } = process;
    const { main } = runtime;
    const { execPath } = host;
    const before = selfParseWorkerCommand();
    runtime.main = "/$bunfs/root/aa";
    host.execPath = join(tmpdir(), "not-aa");
    try {
      expect(selfParseWorkerCommand()).toEqual(before);
    } finally {
      runtime.main = main;
      host.execPath = execPath;
    }
    expect(process.execPath).toBe(execPath);
  });
});

describe("aa __parse from source", () => {
  test("parses through the real CLI entry and the built-in parsers", async () => {
    expectParsedSample(await parseWith([process.execPath, MAIN, "__parse"]));
  });

  test("refuses to run outside the sandbox and prints nothing on stdout", async () => {
    const { stdout, stderr, code } = await run([process.execPath, MAIN, "__parse"]);
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("internal to the parse sandbox");
  });

  test("main.ts loads the network preamble before any other module", async () => {
    const source = await Bun.file(MAIN).text();
    expect(firstImport(source)).toBe('import "#src/parse-child-offline.ts";');
  });

  test("has no network in the parse child, and keeps it in every other command", async () => {
    const probe = join(import.meta.dir, "parse-child-probe.ts");
    const answers = async (env: Record<string, string>) => {
      const child = Bun.spawn([process.execPath, probe], { env, stderr: "inherit" });
      return JSON.parse(await new Response(child.stdout).text());
    };
    const refused = await answers({ AA_PARSE: "1" });
    expect([...refused.globals, ...refused.bun].every((a: string) => a === "refused")).toBe(true);
    const kept = await answers({});
    expect([...kept.globals, ...kept.bun]).not.toContain("refused");
  });

  test("is hidden from help", async () => {
    const { stdout } = await run([process.execPath, MAIN, "--help"]);
    expect(stdout).not.toContain("__parse");
  });
});

withCompiledBinary();

describe("aa __parse in the compiled binary (self-exec)", () => {
  test("the binary starts itself as the worker and parses", async () => {
    expectParsedSample(await parseWith([BINARY, "__parse"]));
  });

  test("the binary opens zips and reads .eml and .msg (bundled msgreader interop)", async () => {
    const result = await parseFixture("sample.zip", "application/zip", [BINARY, "__parse"]);
    expect(result.ok && entrySummary(result.value)).toEqual(SAMPLE_ZIP_ENTRIES);
  });

  test("aa doctor in the binary finds a working sandbox", async () => {
    const { stdout, code } = await run([BINARY, "doctor", "--offline", "--json"]);
    expect(code).toBe(0);
    const sandbox = JSON.parse(stdout).checks.find((c: { name: string }) => c.name === "sandbox");
    expect(sandbox.status).toBe("ok");
  });
});

describe("no plaintext on disk", () => {
  test("the canary scan finds a planted file", async () => {
    const planted = `AA-PLANTED-${Bun.randomUUIDv7()}`;
    const path = join(tmpdir(), `${planted}.txt`);
    const since = Date.now() - 1_000;
    await Bun.write(path, `synthetic ${planted}`);
    try {
      expect(await filesWithCanary([tmpdir()], since, planted)).toEqual([path]);
    } finally {
      await rm(path, { force: true });
    }
  });

  test("a sandboxed parse leaves no file holding the evidence text", async () => {
    const since = Date.now() - 1_000;
    expectParsedSample(await parseWith([process.execPath, MAIN, "__parse"]));
    expectParsedSample(await parseWith([BINARY, "__parse"]));
    const roots = [tmpdir(), dirname(process.execPath), dirname(BINARY), REPO_ROOT];
    expect(await filesWithCanary(roots, since, CANARY)).toEqual([]);
  }, 30_000);
});
