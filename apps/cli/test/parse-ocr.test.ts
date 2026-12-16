import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { bundledAssets, OCR_ASSETS, OCR_SELF_TEST_TEXT } from "@aa/assets";
import { OCR_WORKER_SOURCE } from "@aa/parse";
import { drawText, encodePng, goldenPath, OCR_GOLDEN } from "@aa/parse/testing";
import { checkOcr } from "#src/doctor/ocr-check.ts";
import { ocrWorkerPath } from "#src/wiring.ts";
import { BINARY, buildBinary } from "./compiled-binary.ts";
import { parseFixture, SOURCE } from "./parse-fixtures.ts";

const NO_OCR_PACK: [string, ...string[]] = [
  process.execPath,
  join(import.meta.dir, "no-ocr-worker.ts"),
];
const COMPILED: [string, ...string[]] = [BINARY, "__parse"];
const CAN_UNSHARE =
  process.platform === "linux" &&
  Bun.spawnSync(["unshare", "-rn", "true"], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;

async function expectGoldens(command: [string, ...string[]]) {
  for (const { file, mediaType } of OCR_GOLDEN) {
    const golden = JSON.parse(await Bun.file(goldenPath(file)).text());
    expect(await parseFixture(file, "application/octet-stream", command)).toEqual({
      ok: true,
      value: { ...golden, mediaType },
    });
  }
}

describe("OCR pack wiring", () => {
  test("the worker script is the source file, or the one compiled next to the entry", () => {
    expect(ocrWorkerPath("/home/alex/aa/apps/cli/src/main.ts")).toBe(OCR_WORKER_SOURCE);
    expect(ocrWorkerPath("/$bunfs/root/aa")).toBe("/$bunfs/root/ocr-worker.js");
  });

  test("the embedded self-test image is the synthetic text it claims", async () => {
    const image = bundledAssets.readBytes(OCR_ASSETS.selfTestImage);
    expect(image.ok && image.value).toEqual(encodePng(drawText(OCR_SELF_TEST_TEXT)));
  });
});

describe("OCR through the parse sandbox from source", () => {
  test("reads the image goldens with the embedded language data", async () => {
    await expectGoldens(SOURCE);
  }, 60_000);

  test("without the OCR pack, images are recorded as needing OCR", async () => {
    expect(await parseFixture("sample.png", "image/png", NO_OCR_PACK)).toEqual({
      ok: true,
      value: { mediaType: "image/png", segments: [], status: "needs_ocr" },
    });
  }, 30_000);

  test("the doctor check reads the self-test image", async () => {
    expect(await checkOcr({ command: SOURCE, assets: bundledAssets })).toMatchObject({
      name: "ocr",
      status: "ok",
    });
  }, 60_000);
});

beforeAll(buildBinary, 120_000);

describe("OCR in the compiled binary (worker thread and WASM core embedded)", () => {
  test("reads the image goldens", async () => {
    await expectGoldens(COMPILED);
  }, 60_000);

  test("aa doctor in the binary passes the OCR check", async () => {
    expect(await doctorOcrStatus([])).toBe("ok");
  }, 60_000);

  /** Where user namespaces are allowed (CI smoke also runs it with `sudo unshare -n`). */
  test.skipIf(!CAN_UNSHARE)(
    "passes it with networking blocked",
    async () => {
      expect(await doctorOcrStatus(["unshare", "-rn"])).toBe("ok");
    },
    60_000,
  );
});

async function doctorOcrStatus(prefix: string[]): Promise<string | undefined> {
  const child = Bun.spawn([...prefix, BINARY, "doctor", "--offline", "--json"], {
    env: { PATH: process.env.PATH ?? "" },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  expect(code).toBe(0);
  return JSON.parse(stdout).checks.find((c: { name: string }) => c.name === "ocr")?.status;
}
