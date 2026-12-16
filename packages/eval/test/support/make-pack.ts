/**
 * Writes the evaluation pack and its labels under fixtures/ from their synthetic builders. The
 * pack test keeps the committed files equal to the builders, so rerun this after changing a
 * builder and review the diff: the labels are what the evaluation scores against.
 *
 *   bun packages/eval/test/support/make-pack.ts
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { labelFileTexts } from "#src/index.ts";
import { LABELS_DIR, PACK_DIR } from "./pack/fixtures.ts";
import { packLabels } from "./pack/labels.ts";
import { PACK_FILES } from "./pack/pack.ts";

await rm(PACK_DIR, { recursive: true, force: true });
for (const file of PACK_FILES) {
  await Bun.write(join(PACK_DIR, file.label.path), await file.build());
}
for (const [name, text] of Object.entries(labelFileTexts(packLabels()))) {
  await Bun.write(join(LABELS_DIR, name), text);
}
