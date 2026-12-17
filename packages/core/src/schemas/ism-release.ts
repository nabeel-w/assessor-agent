import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { ScopeMarkId } from "#src/ids.ts";
import { Classification, IsmId, IsmVersion } from "#src/schemas/ism.ts";
import { oneLineText, Sha256Hex } from "#src/schemas/records.ts";

/**
 * One ISM release as `aa` bundles it (FR-2), what changed between two releases (FR-3) and the
 * assessor's scope marks on the pinned release (FR-4).
 */

/** A bare file name inside one snapshot folder: no folders, so it can never point elsewhere. */
const SnapshotFileName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/);

/** One OSCAL file of a release and the SHA-256 of its bytes as published, checked before parsing. */
export const SnapshotFile = z.strictObject({ file: SnapshotFileName, sha256: Sha256Hex });
export type SnapshotFile = z.infer<typeof SnapshotFile>;

/**
 * `snapshot.json`, the manifest of one bundled ISM release: where its OSCAL files came from, under
 * which licence and with which attribution, and which file holds the catalogue and each
 * classification's baseline profile, each pinned by its SHA-256.
 */
export const IsmSnapshotManifest = z.strictObject({
  version: IsmVersion,
  title: z.string().min(1),
  /** Where the files were taken from, as an https URL. */
  source: z.url({ protocol: /^https$/ }),
  licence: z.string().min(1),
  attribution: z.string().min(1),
  catalog: SnapshotFile,
  baselines: z.record(Classification, SnapshotFile),
});
export type IsmSnapshotManifest = z.infer<typeof IsmSnapshotManifest>;

/** A control in both releases whose revision or statement changed. */
export const RevisedControl = z.strictObject({
  ismId: IsmId,
  fromRevision: z.number().int().nonnegative(),
  toRevision: z.number().int().nonnegative(),
  statementChanged: z.boolean(),
});
export type RevisedControl = z.infer<typeof RevisedControl>;

/** What changed from one ISM release to another (FR-3); `aa controls diff --json`. Ids sorted. */
export const IsmReleaseDiff = z.strictObject({
  from: IsmVersion,
  to: IsmVersion,
  added: z.array(IsmId),
  removed: z.array(IsmId),
  revised: z.array(RevisedControl),
});
export type IsmReleaseDiff = z.infer<typeof IsmReleaseDiff>;

/** Why a control is in or out of scope, as the assessor wrote it (FR-4; the CAF asks for one). */
export const ScopeReason = oneLineText(2000);

/**
 * One scope decision on a control of the engagement's pinned release (FR-4). Marks are only
 * added, never changed: a control's scope is its newest mark, and the rest are its history. All
 * but the id are encrypted, since which controls a system leaves out says something about it.
 */
export const ScopeMark = z.strictObject({
  id: plaintextAtRest(ScopeMarkId),
  ismId: IsmId,
  inScope: z.boolean(),
  reason: ScopeReason,
});
export type ScopeMark = z.infer<typeof ScopeMark>;

/** `aa controls scope set --json` and one entry of `aa controls scope list --json`. */
export const ScopeListJson = z.strictObject({
  ismVersion: IsmVersion,
  classification: Classification,
  marks: z.array(ScopeMark.omit({ id: true })),
});
export type ScopeListJson = z.infer<typeof ScopeListJson>;
