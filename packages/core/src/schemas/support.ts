import { z } from "zod";
import { Arch, CliCommand, Platform, ProductVersion } from "#src/constants.ts";
import { ReducedError } from "#src/log-fields.ts";
import { BunVersion, CheckStatus, DoctorCheckName, Libc } from "#src/schemas/doctor.ts";
import { PlainDate } from "#src/schemas/records.ts";

/**
 * Pilot support (P7-T3, SR-2): crash reports and the issue report `aa support` prints. Both are
 * redacted by design: every field is a closed set, a number or a narrow format, so evidence text,
 * file names, paths, prompts, model replies, passphrases and keys cannot pass. Nothing here is ever
 * sent anywhere; the assessor reads the report and copies or saves it themselves.
 */

/**
 * Format 2 (#119) keeps the day of the crash, not its instant: the report sits in clear outside
 * any engagement, so it says no more about when an engagement operation ran than the day.
 */
export const CRASH_REPORT_FORMAT = 2;
/** At most this many stack frames are kept in a crash report. */
export const MAX_CRASH_FRAMES = 24;
/** `aa support` shows at most this many crash reports, the newest first. */
export const MAX_SHOWN_CRASHES = 5;
/** At most this many crash reports are kept; saving one more removes the oldest (#119). */
export const MAX_KEPT_CRASHES = 20;

const segment = "[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}";
/** The last segment names a source file: one of the extensions a bundled source map holds. */
const sourceName = "[A-Za-z0-9_-][A-Za-z0-9_.-]{0,120}\\.(?:ts|tsx|js|mjs|cjs)";
const packageName = "[a-z0-9_-][a-z0-9._-]{0,63}";
/**
 * A source file of our own code or of a bundled library, as the release binary's source map names
 * it: relative to the repo root, under `apps|packages|tools/<name>/src/` or `node_modules/`. No
 * segment starts with a dot, so `.` and `..` cannot appear. Absolute paths (a run from source, a
 * user's folder) never match, and the last segment must end in a source extension, so a
 * frame-shaped line from a nested error's message (`node_modules/x/AcmeCorp-report:1:1`) does
 * not either (#119).
 */
const SOURCE_FILE = new RegExp(
  `^(?:(?:apps|packages|tools)/[a-z0-9-]{1,64}/src|node_modules/(?:@${packageName}/)?${packageName})(?:/${segment}){0,11}/${sourceName}$`,
);

/** One stack frame: file, line and column only; the function name is dropped. */
export const CrashFrame = z.strictObject({
  file: z.string().regex(SOURCE_FILE),
  line: z.number().int().positive().max(10_000_000),
  column: z.number().int().nonnegative().max(10_000_000),
});
export type CrashFrame = z.infer<typeof CrashFrame>;

/** What `aa` saves when it crashes, as `<data-root>/crash-reports/crash-<day>-<n>.json`. */
export const CrashReport = z.strictObject({
  format: z.literal(CRASH_REPORT_FORMAT),
  /** The UTC day it crashed. */
  at: PlainDate,
  version: ProductVersion.optional(),
  platform: Platform.optional(),
  arch: Arch.optional(),
  bun: BunVersion.optional(),
  command: CliCommand.optional(),
  error: ReducedError,
  frames: z.array(CrashFrame).max(MAX_CRASH_FRAMES),
});
export type CrashReport = z.infer<typeof CrashReport>;

/** `aa support --json`: what an issue from a pilot may carry. */
export const SupportReport = z.strictObject({
  version: ProductVersion.optional(),
  platform: Platform.optional(),
  arch: Arch.optional(),
  libc: Libc,
  bun: BunVersion.optional(),
  checks: z.array(z.strictObject({ name: DoctorCheckName, status: CheckStatus })),
  crashes: z.strictObject({
    /** Crash report files found, readable or not. */
    total: z.number().int().nonnegative(),
    /** Files that are not a valid crash report (edited, truncated, another format); never shown. */
    unreadable: z.number().int().nonnegative(),
    shown: z.array(CrashReport).max(MAX_SHOWN_CRASHES),
  }),
});
export type SupportReport = z.infer<typeof SupportReport>;
