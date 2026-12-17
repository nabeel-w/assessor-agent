/**
 * Test support other workspaces may use (`@aa/core/testing`). Never imported by product code
 * (the deps check refuses it), so none of it reaches the binary.
 */
export { firstImport } from "./first-import.ts";
export { probeNetwork } from "./network-probe.ts";
export { throwingLlm } from "./throwing-llm.ts";
