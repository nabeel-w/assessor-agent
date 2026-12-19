import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseSums } from "@aa/core";
import { REPO_ROOT } from "@aa/tools-build/run";
import { TARGETS } from "@aa/tools-build/targets";
import { BUNDLE_DOCS, binaryPath, missingFiles, requiredFiles } from "#src/bundle.ts";
import { listFiles, sha256File } from "#src/files.ts";

describe("bundle layout", () => {
  test("needs every target's binary, the SBOM and the licence report", () => {
    expect(requiredFiles()).toEqual([
      "bun-linux-x64/aa",
      "bun-linux-arm64/aa",
      "bun-linux-x64-musl/aa",
      "bun-linux-arm64-musl/aa",
      "bun-darwin-x64/aa",
      "bun-darwin-arm64/aa",
      "bun-windows-x64/aa.exe",
      "bun-windows-arm64/aa.exe",
      "sbom.cdx.json",
      "LICENCES.md",
    ]);
  });

  test("names what a release folder lacks", () => {
    const present = [...requiredFiles(), "bun-linux-x64/aa.map"].filter(
      (path) => path !== "bun-windows-arm64/aa.exe" && path !== "LICENCES.md",
    );
    expect(missingFiles(present)).toEqual(["bun-windows-arm64/aa.exe", "LICENCES.md"]);
    expect(missingFiles(requiredFiles())).toEqual([]);
  });

  test("ships the install, model setup, providers and support guides from docs/", async () => {
    expect(BUNDLE_DOCS.map((doc) => doc.target)).toEqual([
      "INSTALL.md",
      "MODEL-SETUP.md",
      "PROVIDERS.md",
      "SUPPORT.md",
    ]);
    for (const doc of BUNDLE_DOCS) {
      expect(await Bun.file(join(REPO_ROOT, doc.source)).exists()).toBe(true);
    }
    const install = await Bun.file(join(REPO_ROOT, "docs/offline-install.md")).text();
    for (const target of TARGETS) expect(install).toContain(`\`${target}\``);
    const models = await Bun.file(join(REPO_ROOT, "docs/model-setup.md")).text();
    expect(models).toContain("## llama.cpp `llama-server` (default)");
    expect(models).toContain("## Ollama");
  });
});

/** Runs the release CLI from the repo root, as the workflow does. */
async function release(...args: string[]): Promise<{ code: number; stdout: string }> {
  const proc = Bun.spawn([process.execPath, "tools/release/src/cli.ts", ...args], {
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = await new Response(proc.stdout).text();
  return { code: await proc.exited, stdout };
}

describe("release bundle (end to end, synthetic release folder)", () => {
  const outDir = `dist/test-bundle-${process.pid}`;
  const dir = join(REPO_ROOT, outDir);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** Fake binaries and reports: the bundle step reads none of their content. */
  function writeRelease(skip: string | undefined): void {
    rmSync(dir, { recursive: true, force: true });
    for (const path of requiredFiles().filter((p) => p !== skip)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), `synthetic ${path}\n`);
    }
  }

  test("fails, naming the file, on an incomplete release folder", async () => {
    writeRelease(binaryPath("bun-darwin-arm64"));
    const { code, stdout } = await release("bundle", "--out", outDir);
    expect(code).toBe(1);
    expect(stdout).toContain(`missing: ${outDir}/bun-darwin-arm64/aa`);
    expect(listFiles(dir)).not.toContain("INSTALL.md");
  });

  test("adds the guides, and checksums then list every file of the bundle", async () => {
    writeRelease(undefined);
    expect((await release("bundle", "--out", outDir)).code).toBe(0);
    expect(await Bun.file(join(dir, "INSTALL.md")).text()).toBe(
      await Bun.file(join(REPO_ROOT, "docs/offline-install.md")).text(),
    );
    expect((await release("checksums", "--out", outDir)).code).toBe(0);
    const sums = parseSums(await Bun.file(join(dir, "SHA256SUMS")).text());
    if (!sums.ok) throw new Error(sums.message);
    const listed = sums.digests.map((digest) => digest.path);
    expect(listed).toEqual(listFiles(dir).filter((path) => path !== "SHA256SUMS"));
    expect(listed).toContain("MODEL-SETUP.md");
    const binary = sums.digests.find((digest) => digest.path === "bun-windows-x64/aa.exe");
    expect(binary?.sha256).toBe(await sha256File(join(dir, "bun-windows-x64/aa.exe")));
  });
});
