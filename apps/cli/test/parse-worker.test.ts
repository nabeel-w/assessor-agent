import { beforeAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseInSandbox } from "@aa/sandbox";
import { isCompiledEntryPath, parseWorkerCommand } from "#src/wiring.ts";
import { filesWithCanary } from "./canary-scan.ts";
import { entrySummary, parseFixture, SAMPLE_ZIP_ENTRIES } from "./parse-fixtures.ts";

const MAIN = resolve(import.meta.dir, "..", "src", "main.ts");
const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");
const BINARY = resolve(REPO_ROOT, "dist", "host", process.platform === "win32" ? "aa.exe" : "aa");
const CANARY = `AA-CANARY-${Bun.randomUUIDv7()}`;
const SAMPLE = new TextEncoder().encode(`synthetic line\n${CANARY}\n`);

const parseWith = (command: [string, ...string[]]) =>
  parseInSandbox({ mediaType: "text/plain", bytes: SAMPLE }, { command });

const expectParsedSample = (result: Awaited<ReturnType<typeof parseWith>>) =>
  expect(result).toEqual({
    ok: true,
    value: {
      mediaType: "text/plain",
      segments: [{ text: `synthetic line\n${CANARY}\n`, lineStart: 1, lineEnd: 2 }],
    },
  });

async function run(argv: string[], env: Record<string, string> = {}) {
  const child = Bun.spawn(argv, { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, code };
}

describe("parse worker command", () => {
  test("tells a compiled entry from a source run on every platform", () => {
    expect(isCompiledEntryPath("/$bunfs/root/aa")).toBe(true);
    expect(isCompiledEntryPath("B:\\~BUN\\root\\aa.exe")).toBe(true);
    expect(isCompiledEntryPath("B:/~BUN/root/aa.exe")).toBe(true);
    expect(isCompiledEntryPath("/home/alex/aa/apps/cli/src/main.ts")).toBe(false);
    expect(isCompiledEntryPath("C:\\aa\\apps\\cli\\src\\main.ts")).toBe(false);
  });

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

  test("is hidden from help", async () => {
    const { stdout } = await run([process.execPath, MAIN, "--help"]);
    expect(stdout).not.toContain("__parse");
  });
});

// The compiled binary, built with the repo's own build:host script, so the flags stay in one place.
beforeAll(async () => {
  const { code } = await run([process.execPath, "run", "build:host"], {
    PATH: process.env.PATH ?? "",
  });
  if (code !== 0) throw new Error("bun run build:host failed");
}, 120_000);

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
