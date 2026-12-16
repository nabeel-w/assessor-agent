import { type AssetReader, OCR_ASSETS, OCR_SELF_TEST_TEXT } from "@aa/assets";
import { parseInSandbox } from "@aa/sandbox";
import type { DoctorCheck } from "#src/doctor/report.ts";

/** OCR starts its engine first; slow runners need more than the plain sandbox check's time. */
const CHECK_TIMEOUT_MS = 30_000;
const EXPECTED = OCR_SELF_TEST_TEXT.join("\n");

export interface OcrCheckInput {
  readonly command: readonly [string, ...string[]];
  readonly assets: AssetReader;
}

const check = (status: DoctorCheck["status"], detail: string): DoctorCheck => ({
  name: "ocr",
  status,
  detail,
});

/**
 * Reads the OCR pack's synthetic self-test image through the parse sandbox, the way ingest will
 * read an image, and compares the text with what the image shows. It proves the OCR worker
 * thread and its WASM core start from this executable with the embedded language data, and
 * download nothing. A build without the pack reports the check skipped: images are then
 * recorded as needing OCR.
 */
export async function checkOcr(input: OcrCheckInput): Promise<DoctorCheck> {
  const image = input.assets.readBytes(OCR_ASSETS.selfTestImage);
  const hasPack = input.assets.list(OCR_ASSETS.languageData).length > 0;
  if (!image.ok || !hasPack) {
    return check("skipped", "no OCR pack in this build; images are recorded as needing OCR");
  }
  const result = await parseInSandbox(
    { mediaType: "image/png", bytes: image.value },
    { command: input.command, limits: { timeoutMs: CHECK_TIMEOUT_MS } },
  );
  if (!result.ok) return check("failed", `OCR self-test failed (${result.error.code})`);
  const text = result.value.segments.map((segment) => segment.text).join("\n");
  if (text !== EXPECTED) return check("failed", "OCR self-test read the wrong text");
  return check("ok", "self-test image read offline with the embedded eng data");
}
