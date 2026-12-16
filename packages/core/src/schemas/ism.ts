import { z } from "zod";

/**
 * Security classifications the ISM publishes a baseline for: NON-CLASSIFIED, OFFICIAL: Sensitive,
 * PROTECTED, SECRET and TOP SECRET (PRD, The ISM in machine-readable form).
 */
export const Classification = z.enum(["NC", "OS", "P", "S", "TS"]);
export type Classification = z.infer<typeof Classification>;

/** An ISM release as ASD dates it: `YYYY.MM` or `YYYY.MM.DD`, for example `2026.12`. */
export const IsmVersion = z
  .string()
  .regex(
    /^\d{4}\.(?:0[1-9]|1[0-2])(?:\.(?:0[1-9]|[12]\d|3[01]))?$/,
    "ISM version must be YYYY.MM or YYYY.MM.DD",
  );
export type IsmVersion = z.infer<typeof IsmVersion>;

/** The canonical form of an ISM control id, for example `ISM-1507`. */
export const IsmId = z.string().regex(/^ISM-\d{4}$/, "ISM id must look like ISM-1507");
export type IsmId = z.infer<typeof IsmId>;

/** Essential Eight maturity levels a control can belong to. */
export const EssentialEightLevel = z.enum(["ML1", "ML2", "ML3"]);
export type EssentialEightLevel = z.infer<typeof EssentialEightLevel>;

/**
 * One ISM control (BUILD-SPEC Appendix A). `family` is the guideline the control sits in and
 * `topic` the innermost group around it; `essentialEight` is empty for controls outside it.
 */
export const Control = z.strictObject({
  ismId: IsmId,
  revision: z.number().int().nonnegative(),
  updated: z.string().min(1),
  statement: z.string().min(1),
  guidance: z.string(),
  applicability: z.array(Classification),
  essentialEight: z.array(EssentialEightLevel),
  family: z.string().min(1),
  topic: z.string().min(1),
});
export type Control = z.infer<typeof Control>;

/** A bare file name inside one snapshot folder: no folders, so it can never point elsewhere. */
const SnapshotFileName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/);

/**
 * `snapshot.json`, the manifest of one bundled ISM release: where its OSCAL files came from and
 * which file holds the catalogue and each classification's baseline profile.
 */
export const IsmSnapshotManifest = z.strictObject({
  version: IsmVersion,
  title: z.string().min(1),
  source: z.string().min(1),
  licence: z.string().min(1),
  catalog: SnapshotFileName,
  baselines: z.record(Classification, SnapshotFileName),
});
export type IsmSnapshotManifest = z.infer<typeof IsmSnapshotManifest>;

/** `aa controls list --json`: the controls of one ISM release in scope for one classification. */
export const ControlsListJson = z.strictObject({
  ismVersion: IsmVersion,
  classification: Classification,
  controls: z.array(Control),
});
export type ControlsListJson = z.infer<typeof ControlsListJson>;

/** How a client may write a control id: `ISM-1507`, `ism-1507`, `ISM 1507`, `ISM1507` or `1507`. */
const LOOSE_ISM_ID = /^(?:ism)?\s*[-\u2010-\u2015\u2212_]?\s*(\d{1,4})$/i;

/**
 * A control id as a client wrote it, in its canonical form (`ISM-1507`), or undefined. Fewer
 * than four digits are padded (`41` is `ISM-0041`): a spreadsheet stores an id typed as a number
 * without its leading zeros.
 */
export function normaliseIsmId(text: string): IsmId | undefined {
  const digits = LOOSE_ISM_ID.exec(text.normalize("NFKC").trim())?.[1];
  return digits === undefined ? undefined : `ISM-${digits.padStart(4, "0")}`;
}

/** Whether a control id cell writes the `ISM` prefix, as an annex's id column does. */
export const hasIsmPrefix = (text: string): boolean => /^\s*ism/i.test(text.normalize("NFKC"));
