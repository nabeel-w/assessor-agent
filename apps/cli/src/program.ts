import { Command } from "@commander-js/extra-typings";
import { registerDoctor } from "#src/commands/doctor.ts";
import { registerParseWorker } from "#src/commands/parse-worker.ts";
import { VERSION } from "#src/version.ts";

/** Builds the `aa` command tree. Kept separate from main.ts so tests can drive it. */
export function buildProgram(): Command {
  const program = new Command()
    .name("aa")
    .description("Assessor Agent: a local-first assistant for IRAP assessors")
    .version(VERSION, "-v, --version", "print the version")
    .showHelpAfterError();
  registerDoctor(program);
  registerParseWorker(program);
  return program;
}
