import { z } from "zod";
import { Arch, CliCommand, Platform, ProductVersion } from "#src/constants.ts";
import { ReducedError } from "#src/log-fields.ts";
import { BunVersion, CheckStatus, DoctorCheckName, Libc } from "#src/schemas/doctor.ts";

/**
 * Pilot support (P7-T3, SR-2): crash reports and the issue report `aa support` prints. Both are
 * redacted by design: every field is a closed set, a number or a narrow format, so evidence text,
 * file names, paths, prompts, model replies, passphrases and keys cannot pass. Nothing here is ever
 * sent anywhere; the assessor reads the report and copies or saves it themselves.
 */

export const CRASH_REPORT_FORMAT = 1;
/** At most this many stack frames are kept in a crash report. */
export const MAX_CRASH_FRAMES = 24;
/** `aa support` shows at most this many crash reports, the newest first. */
export const MAX_SHOWN_CRASHES = 5;

const segment = "[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}";
const packageName = "[a-z0-9_-][a-z0-9._-]{0,63}";
/**
 * A source file of our own code or of a bundled library, as the release binary's source map names
 * it: relative to the repo root, under `apps|packages|tools/<name>/src/` or `node_modules/`. No
 * segment starts with a dot, so `.` and `..` cannot appear. Absolute paths (a run from source, a
 * user's folder) never match.
 */
const SOURCE_FILE = new RegExp(
  `^(?:(?:apps|packages|tools)/[a-z0-9-]{1,64}/src|node_modules/(?:@${packageName}/)?${packageName})(?:/${segment}){1,12}$`,
);

/** One stack frame: file, line and column only; the function name is dropped. */
export const CrashFrame = z.strictObject({
  file: z.string().regex(SOURCE_FILE),
  line: z.number().int().positive().max(10_000_000),
  column: z.number().int().nonnegative().max(10_000_000),
});
export type CrashFrame = z.infer<typeof CrashFrame>;

/** What `aa` saves when it crashes, as `<data-root>/crash-reports/<id>.json`. */
export const CrashReport = z.strictObject({
  format: z.literal(CRASH_REPORT_FORMAT),
  at: z.iso.datetime(),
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
