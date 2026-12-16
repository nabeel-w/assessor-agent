import { type AssetReader, bundledAssets } from "@aa/assets";
import { Command } from "@commander-js/extra-typings";
import { registerAudit } from "#src/commands/audit.ts";
import { registerControls } from "#src/commands/controls.ts";
import { registerDoctor } from "#src/commands/doctor.ts";
import { registerParseWorker } from "#src/commands/parse-worker.ts";
import { VERSION } from "#src/version.ts";

/** What the command tree reads from outside itself; tests swap in fixtures. */
export interface ProgramDeps {
  readonly assets: AssetReader;
}

/** Builds the `aa` command tree. Kept separate from main.ts so tests can drive it. */
export function buildProgram(deps: ProgramDeps = { assets: bundledAssets }): Command {
  const program = new Command()
    .name("aa")
    .description("Assessor Agent: a local-first assistant for IRAP assessors")
    .version(VERSION, "-v, --version", "print the version")
    .showHelpAfterError();
  registerAudit(program);
  registerControls(program, deps.assets);
  registerDoctor(program);
  registerParseWorker(program);
  return program;
}
