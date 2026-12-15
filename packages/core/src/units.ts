/**
 * Byte units. The spec writes its limits in decimal units ("200 MB per file", "2 GB total
 * uncompressed", "RSS passes 512 MB") and spells out binary units where it means them ("64 MiB",
 * "100 KiB"), so MB and GB are 10^6 and 10^9, KiB and MiB 2^10 and 2^20.
 */
export const KiB = 1024;
export const MiB = 1024 * KiB;
export const MB = 1_000_000;
export const GB = 1_000_000_000;
