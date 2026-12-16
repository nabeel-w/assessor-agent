/**
 * True for an entry path (`Bun.main`) inside a `bun build --compile` executable: the embedded
 * entry lives under `/$bunfs/` on Linux and macOS and under `B:\~BUN\` on Windows.
 */
export const isCompiledEntryPath = (entryPath: string): boolean =>
  /^(?:\/\$bunfs\/|[A-Za-z]:[\\/]~BUN[\\/])/.test(entryPath);
