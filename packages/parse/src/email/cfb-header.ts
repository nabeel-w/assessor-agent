const HEADER_BYTES = 512;

/**
 * True if a compound file's header (MS-CFB 2.2) fits the file it heads: a 512 or 4096-byte
 * sector size, and no more FAT, mini-FAT or DIFAT sectors, nor a directory start, than the file
 * has sectors. msgreader trusts these counts, so a file that claims 2^31 FAT sectors behind a
 * DIFAT chain that loops on itself grows its memory until the watchdog kills it; this check turns
 * it away first, in constant time.
 */
export function cfbHeaderFits(bytes: Uint8Array): boolean {
  if (bytes.byteLength < HEADER_BYTES) return false;
  const header = new DataView(bytes.buffer, bytes.byteOffset, HEADER_BYTES);
  const shift = header.getUint16(30, true);
  if (shift !== 9 && shift !== 12) return false;
  const sectorBytes = 2 ** shift;
  const sectors = Math.ceil(Math.max(0, bytes.byteLength - sectorBytes) / sectorBytes);
  const counts = [44, 64, 72].map((at) => header.getUint32(at, true));
  return counts.every((count) => count <= sectors) && header.getUint32(48, true) < sectors;
}
