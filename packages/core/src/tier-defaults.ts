import { TierDefault } from "#src/schemas/tuning.ts";

/**
 * The release targets a tier's default must meet on the synthetic pack (PRD, Evaluation suite):
 * Effective proposed where the label is not Effective on under 1% of controls, and at least 90%
 * of the seeded gaps found. Every citation must name labelled evidence somewhere (precision is
 * measured), and no Effective may stand without a citation.
 */
export const TUNING_TARGETS = {
  falseEffectiveBelow: 0.01,
  gapRecallAtLeast: 0.9,
} as const;

/**
 * The recommended setup per hardware tier: the one place `aa model defaults`, the docs and the
 * tuning loop read (P5-T6). Each entry is what `bun run eval:tune` picks from the committed
 * results file (`packages/eval/tuning/results.json`); a test keeps the two equal. No model has
 * been recorded yet, so every tier is provisional: the BUILD-SPEC starting list stands until a
 * recorded run justifies a named model.
 */
export const TIER_DEFAULTS: readonly TierDefault[] = [
  {
    tier: "laptop",
    mode: "model",
    model: null,
    prompt: "propose@1",
    status: "provisional",
    basis: "BUILD-SPEC starting list: a 20B to 30B open-weight model in 4-bit; no recorded run yet",
    recorded: null,
  },
  {
    tier: "gpu-server",
    mode: "model",
    model: null,
    prompt: "propose@1",
    status: "provisional",
    basis: "BUILD-SPEC starting list: a 70B to 120B open-weight model; no recorded run yet",
    recorded: null,
  },
  {
    tier: "weak-laptop",
    mode: "rules-only",
    model: null,
    prompt: "propose@1",
    status: "provisional",
    basis: "BUILD-SPEC: rules-only mode, plus a small model for aa ask; no recorded run yet",
    recorded: null,
  },
  {
    tier: "hosted",
    mode: "model",
    model: "gemini-3.1-flash-lite",
    prompt: "propose@1",
    status: "provisional",
    basis: "The evaluation workflow's model (NC only, --allow-hosted); no recorded run yet",
    recorded: null,
  },
].map((entry) => TierDefault.parse(entry));
