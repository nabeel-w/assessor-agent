/**
 * SOURCE_DATE_EPOCH (reproducible-builds.org): one fixed time per source tree, used for every
 * time stamp a release writes, so two builds of the same commit are byte for byte the same.
 */

/** 9999-12-31T23:59:59Z, the last second an ISO 8601 date with a four-digit year can show. */
const MAX_EPOCH = 253_402_300_799;

/** Parses a SOURCE_DATE_EPOCH value: whole seconds since 1970, digits only. */
export function parseEpoch(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d{1,12}$/.test(trimmed)) return undefined;
  const epoch = Number(trimmed);
  return epoch <= MAX_EPOCH ? epoch : undefined;
}

/** The epoch as an ISO 8601 UTC time without fractions, for example `2026-12-15T00:00:00Z`. */
export function epochToIso(epoch: number): string {
  return new Date(epoch * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * The environment for a release build: the given one plus a fixed epoch, time zone and locale,
 * so nothing in the build depends on when or where it ran.
 */
export function reproducibleEnv(
  base: Readonly<Record<string, string | undefined>>,
  epoch: number,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) if (value !== undefined) env[name] = value;
  return { ...env, SOURCE_DATE_EPOCH: String(epoch), TZ: "UTC", LC_ALL: "C", LANG: "C" };
}
