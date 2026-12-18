#!/usr/bin/env bun
// First, so the parse child has no network before anything else loads.
import "#src/parse-child-offline.ts";
// Second, so the executable the parse sandbox re-executes is read before any command runs.
import "#src/startup-exec-path.ts";
import { EXIT_CODE } from "@aa/core";
import { isParseWorkerEnv } from "@aa/sandbox";
import { buildProgram } from "#src/program.ts";
import { installCrashHandlers, processCrashDeps, reportCrash } from "#src/support/crash-handler.ts";

// The parse child saves no crash report (it writes no files) and keeps Bun's handling of uncaught
// errors, which its sandbox relies on; every other command reports crashes redacted (P7-T3).
const parseChild = isParseWorkerEnv(process.env);
const crashDeps = processCrashDeps(!parseChild);
if (!parseChild) installCrashHandlers(crashDeps);

buildProgram()
  .parseAsync(process.argv)
  .catch((error: unknown) => {
    reportCrash(error, crashDeps);
    process.exitCode = EXIT_CODE.internal;
  });
