/**
 * Run as its own process by parse-worker.test.ts, with or without `AA_PARSE=1`: loads the parse
 * child's preamble as main.ts does, then prints, as JSON, how the network APIs answer.
 */
import "#src/parse-child-offline.ts";
import { probeNetwork } from "@aa/core/testing";

process.stdout.write(JSON.stringify(probeNetwork()));
