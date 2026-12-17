/**
 * The first `import` line of a module's source, for tests that check a preamble (such as the
 * network refusal) is loaded before anything else: imports run in source order.
 */
export const firstImport = (source: string): string | undefined =>
  source.match(/^import .*$/m)?.[0];
