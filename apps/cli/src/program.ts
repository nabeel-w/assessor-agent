import { Command } from "@commander-js/extra-typings";
import { registerControls } from "#src/commands/controls.ts";
import { registerDoctor } from "#src/commands/doctor.ts";
import { VERSION } from "#src/version.ts";

/** Builds the `aa` command tree. Kept separate from main.ts so tests can drive it. */
export function buildProgram(): Command {
  const program = new Command()
    .name("aa")
    .description("Assessor Agent: a local-first assistant for IRAP assessors")
    .version(VERSION, "-v, --version", "print the version")
    .showHelpAfterError();
  registerControls(program);
  registerDoctor(program);
  return program;
}
