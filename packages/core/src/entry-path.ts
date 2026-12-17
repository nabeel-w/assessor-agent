/**
 * True for a path inside a `bun build --compile` executable (`Bun.main`, or a module's inlined
 * `import.meta.dir` with a trailing `/`): the embedded root lives
 * under `/$bunfs/` on Linux and macOS and under `B:\~BUN\` on Windows.
 */
export const isCompiledEntryPath = (entryPath: string): boolean =>
  /^(?:\/\$bunfs\/|[A-Za-z]:[\\/]~BUN[\\/])/.test(entryPath);
