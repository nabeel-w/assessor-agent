import { z } from "zod";

/** The C library of a Linux host as `aa doctor` detects it; `not_applicable` on macOS and Windows. */
export const Libc = z.enum(["glibc", "musl", "unknown", "not_applicable"]);
export type Libc = z.infer<typeof Libc>;

/** The checks `aa doctor` runs, in the order it reports them. */
export const DoctorCheckName = z.enum([
  "bundle",
  "keychain",
  "sqlite",
  "permissions",
  "sandbox",
  "ocr",
  "endpoint",
]);
export type DoctorCheckName = z.infer<typeof DoctorCheckName>;

export const CheckStatus = z.enum(["ok", "failed", "not_checked", "skipped"]);
export type CheckStatus = z.infer<typeof CheckStatus>;

/** The Bun runtime's version (`Bun.version`), such as `1.4.4` or `1.4.5-canary.3`. */
export const BunVersion = z
  .string()
  .regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[a-z0-9][a-z0-9.]{0,31})?$/);
export type BunVersion = z.infer<typeof BunVersion>;
