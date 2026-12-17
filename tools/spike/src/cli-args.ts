export interface SpikeArgs {
  mode: string;
  out?: string;
  only: string[];
}

export type ParsedArgs = { ok: true; args: SpikeArgs } | { ok: false; message: string };

export const USAGE = "usage: spike --mode <label> [--out <file.json>] [--only <item>]...";

/** `--mode` labels the run in every result; `--only` may repeat to pick items by name. */
export function parseArgs(argv: readonly string[], known: readonly string[]): ParsedArgs {
  const args: SpikeArgs = { mode: "", only: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) return { ok: false, message: USAGE };
    if (flag === "--mode") args.mode = value;
    else if (flag === "--out") args.out = value;
    else if (flag === "--only" && known.includes(value)) args.only.push(value);
    else if (flag === "--only") return { ok: false, message: `unknown item: ${value}\n${USAGE}` };
    else return { ok: false, message: USAGE };
  }
  if (args.mode === "") return { ok: false, message: USAGE };
  return { ok: true, args };
}
