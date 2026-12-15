import {
  emptyDescriptorEntry,
  gapBeforeEndRecord,
  honestDocx,
  honestStreamedXlsx,
  secondEndRecord,
  twoZip64Fields,
} from "./hostile-zip.ts";
import { SAMPLE_TEXT, sampleEml, sampleMsg } from "./samples.ts";
import { buildZip, nestZip } from "./zip-builder.ts";

const encode = (text: string) => new TextEncoder().encode(text);

/**
 * The synthetic files committed under test/fixtures, for tests outside this package that run
 * them through the sandbox and the compiled binary. fixtures.test.ts keeps each file equal to
 * the builder here, so the bytes on disk always have a known, synthetic origin.
 */
export const FIXTURES: Readonly<Record<string, () => Uint8Array>> = {
  "sample.eml": () =>
    sampleEml({ name: "note.txt", type: "text/plain", bytes: encode(SAMPLE_TEXT) }),
  "sample.msg": sampleMsg,
  "sample.zip": () =>
    buildZip([
      { name: "policy.txt", data: SAMPLE_TEXT },
      { name: "mail/evidence.msg", data: sampleMsg() },
      { name: "mail/forward.eml", data: sampleEml() },
      { name: "report.pdf", data: SAMPLE_TEXT },
      { name: "../escape.txt", data: SAMPLE_TEXT },
    ]),
  "bomb.zip": () => buildZip([{ name: "zeros.txt", data: new Uint8Array(40_000_000) }]),
  "too-deep.zip": () =>
    nestZip(buildZip([{ name: "deep.txt", data: SAMPLE_TEXT }]), "level.zip", 3),
  "honest.docx": honestDocx,
  "honest-streamed.xlsx": honestStreamedXlsx,
  "hostile-a-gap.docx": gapBeforeEndRecord,
  "hostile-b-zip64x2.docx": twoZip64Fields,
  "hostile-c-eocd.xlsx": secondEndRecord,
  "hostile-d-descriptor.xlsx": emptyDescriptorEntry,
};
