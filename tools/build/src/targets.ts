/**
 * Bun compile targets from the BUILD-SPEC platform matrix. The six first-class targets plus the
 * two `-musl` variants shipped for Alpine-style Linux servers.
 */
export const TARGETS = [
  "bun-linux-x64",
  "bun-linux-arm64",
  "bun-linux-x64-musl",
  "bun-linux-arm64-musl",
  "bun-darwin-x64",
  "bun-darwin-arm64",
  "bun-windows-x64",
  "bun-windows-arm64",
] as const;

export type Target = (typeof TARGETS)[number];

/** A target, or `host` for the machine running the build (`bun run build:host`). */
export type BuildTarget = Target | "host";

export function isTarget(value: string): value is Target {
  return (TARGETS as readonly string[]).includes(value);
}

/** Bun appends `.exe` to the outfile for Windows targets; callers use this to find the binary. */
export function binaryName(target: BuildTarget, base = "aa"): string {
  const windows =
    target === "host" ? process.platform === "win32" : target.startsWith("bun-windows-");
  return windows ? `${base}.exe` : base;
}
