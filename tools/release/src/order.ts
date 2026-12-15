/**
 * Orders strings by UTF-16 code unit, never by locale, so every sorted list a release writes
 * (file lists, checksums, SBOM components) is the same on every machine.
 */
export function byCodeUnit(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
