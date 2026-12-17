import { z } from "zod";
import { EvalComparison, EvalReport } from "#src/schemas/eval-report.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { ModelEndpoint } from "#src/schemas/model-provider.ts";

/**
 * The model matrix of P4-T3: which models the evaluation runs on the synthetic pack, one entry
 * per model and hardware tier, and what it produced. `@aa/eval` reads an `EvalMatrix` file, runs
 * every entry and writes one `MatrixResult` with a report per entry.
 */

/**
 * The hardware tiers of BUILD-SPEC, Model runtime (weak laptop, laptop with 32 GB or more, firm
 * server with a GPU), and `hosted` for a hosted provider (Amendment A1).
 */
export const HardwareTier = z.enum(["weak-laptop", "laptop", "gpu-server", "hosted"]);
export type HardwareTier = z.infer<typeof HardwareTier>;

/** An entry's label, also the start of its output file names: lowercase, digits, `.`, `_`, `-`. */
export const MatrixLabel = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "invalid matrix label");
export type MatrixLabel = z.infer<typeof MatrixLabel>;

/**
 * One model to evaluate. `embeddings` null runs keyword search alone. `minCallIntervalMs` spaces
 * model calls out, for a provider's requests-per-minute limit.
 */
export const MatrixEntry = z.strictObject({
  label: MatrixLabel,
  tier: HardwareTier,
  chat: ModelEndpoint,
  embeddings: ModelEndpoint.nullable(),
  minCallIntervalMs: z.int().min(0).max(120_000).default(0),
});
export type MatrixEntry = z.infer<typeof MatrixEntry>;

/**
 * The matrix file. `allowHosted` is `--allow-hosted` for the evaluation's NC engagement: without
 * it a hosted endpoint is refused before anything is sent.
 */
export const EvalMatrix = z
  .strictObject({
    formatVersion: z.literal(1),
    allowHosted: z.boolean().default(false),
    entries: z.array(MatrixEntry).min(1).max(20),
  })
  .refine(
    (matrix) => new Set(matrix.entries.map((e) => e.label)).size === matrix.entries.length,
    "each matrix entry has its own label",
  );
export type EvalMatrix = z.infer<typeof EvalMatrix>;

/** One entry's result: its report, and its comparison with the first entry (none for the first). */
export const MatrixEntryResult = z.strictObject({
  label: MatrixLabel,
  tier: HardwareTier,
  report: EvalReport,
  comparedWithFirst: EvalComparison.nullable(),
});
export type MatrixEntryResult = z.infer<typeof MatrixEntryResult>;

/** The whole matrix run: the controls assessed and every entry's result, in matrix order. */
export const MatrixResult = z.strictObject({
  formatVersion: z.literal(1),
  dryRun: z.boolean(),
  controls: z.array(IsmId).min(1),
  entries: z.array(MatrixEntryResult).min(1),
});
export type MatrixResult = z.infer<typeof MatrixResult>;
