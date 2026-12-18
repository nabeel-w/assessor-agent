/**
 * The running executable (`process.execPath`) as it was when the CLI started: the `aa` binary, or
 * `bun` from source. The parse sandbox re-executes it, and `process.execPath` is writable, so it is
 * read once here, before any command runs (main.ts imports this module second, right after the
 * parse child's network refusal), and never again.
 */
export const STARTUP_EXEC_PATH: string = process.execPath;
