/**
 * `aa __parse` exactly as wired (`runWiredParseWorker`), but with the text leaf swapped for one
 * that leaves a promise rejection nobody handles behind in its last tick, as a leaf around a
 * third-party library could. The sandbox tests start it in place of the CLI. All data is
 * synthetic.
 */
import { type LeafParser, MEDIA } from "@aa/parse";
import { LEAF_PARSERS } from "@aa/parse/testing";
import { runWiredParseWorker } from "#src/commands/parse-worker.ts";

const strayLeaf = (leaf: LeafParser): LeafParser => ({
  mediaType: leaf.mediaType,
  parse: (bytes, ctx) => {
    Promise.reject(new Error("synthetic stray rejection"));
    return leaf.parse(bytes, ctx);
  },
});

await runWiredParseWorker(
  LEAF_PARSERS.map((leaf) => (leaf.mediaType === MEDIA.text ? strayLeaf(leaf) : leaf)),
);
