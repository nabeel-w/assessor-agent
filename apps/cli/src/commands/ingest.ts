import { Classification, EXIT_CODE, err, ok, type Result } from "@aa/core";
import { checkEvidencePath, checkIngestOptions, ingestEvidence, sandboxParser } from "@aa/ingest";
import { mediaTypeForName } from "@aa/parse";
import { openKeywordIndex } from "@aa/search";
import { type Command, Option } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { loadManifest } from "#src/engagement/manifest.ts";
import { closeEngagement, type OpenEngagement, openEngagement } from "#src/engagement/session.ts";
import { notStored, renderIngestText } from "#src/ingest/render.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/** The exit status of a process ended by SIGINT, as a shell reports it. */
const INTERRUPTED = 130;

/** Shows `done of total` on one line of an interactive stderr; nothing anywhere else. */
function progressLine(enabled: boolean) {
  return {
    show: (done: number, total: number) => {
      if (enabled) process.stderr.write(`\r  ingesting ${done} of ${total} files`);
    },
    clear: () => {
      if (enabled) process.stderr.write("\r\u001b[2K");
    },
  };
}

/**
 * Adds the chunks just stored to the keyword index (BUILD-SPEC: the index is built during
 * `aa ingest`). A run stopped with Ctrl-C leaves them for the next ingest or search to index.
 */
async function indexChunks(opened: OpenEngagement): Promise<Result<void>> {
  const index = await openKeywordIndex(opened.store, opened.session);
  const synced = index.ok ? await index.value.sync() : index;
  return synced.ok ? ok(undefined) : synced;
}

/**
 * `aa ingest <path> --engagement <id> [--label] [--from] [--include-hidden] [--recovery]
 * [--data-dir] [--json]` (FR-10 to FR-13): unlocks the engagement, takes a folder or file of
 * evidence into it (@aa/ingest: hashed, copied encrypted, parsed in the sandbox, chunked,
 * audited), adds the new chunks to the keyword index (blinded tokens only) and locks it again. Progress shows on stderr at a terminal, as counts only. Ctrl-C
 * stops the run and reports what was done: the sandbox kills the parse in hand, and that file is
 * not recorded (its copy is discarded) but left for the next run, so no file is stored as
 * `crashed`; a second Ctrl-C ends at once. Either way, running the same command again carries
 * on. The label, the supplier and that the path exists are checked before the unlock, the label
 * and supplier against the engagement's manifest (and again after it, against its own record).
 *
 * Exit status: 0 when every file found was stored or already stored (files that gave no text are
 * listed, and stay as they are); 1 when the run stopped early (`complete: false`) or left files
 * or folders `not_stored` (unreadable, replaced or changed while read, or a parse that failed for
 * the machine's sake), which running the same command again tries again (a parse that fails for
 * the machine's sake on `MAX_INGEST_ATTEMPTS` runs is then stored as failed); 130 on a second
 * Ctrl-C.
 */
export function registerIngest(program: Command, deps: CommandDeps): void {
  program
    .command("ingest")
    .description("take a folder or file of evidence into the engagement, encrypted and parsed")
    .argument("<path>", "the evidence folder or file (originals are only read, never changed)")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .addOption(
      new Option(
        "--label <classification>",
        "classification of this evidence (default: the engagement's)",
      ).choices(Classification.options),
    )
    .option("--from <supplier>", "who supplied the evidence, such as the client's ISSO")
    .option("--include-hidden", "also take files and folders whose names start with a dot")
    .option("--recovery", "unlock with the recovery code instead of the keychain or passphrase")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (path, options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const loaded = await loadManifest(dataRoot, options.engagement);
      const checked = loaded.ok
        ? checkIngestOptions(
            { label: options.label, suppliedBy: options.from },
            loaded.value.manifest.classification,
          )
        : loaded;
      const found = checked.ok ? await checkEvidencePath(path) : checked;
      if (!found.ok) {
        reportError(found.error, options);
        return;
      }
      const method = options.recovery === true ? "recovery" : "any";
      const opened = await openEngagement(dataRoot, options.engagement, method, deps);
      if (!opened.ok) {
        reportError(opened.error, options);
        return;
      }
      const stop = new AbortController();
      // Removing the listener inside it would end the process on this same signal (Bun), so
      // the listener stays and ends the process itself on the second Ctrl-C.
      const onInterrupt = () => {
        if (stop.signal.aborted) process.exit(INTERRUPTED);
        deps.warn(
          "\naa: stopping; the file in hand is left for the next run (Ctrl-C again to end now)\n",
        );
        stop.abort();
      };
      process.on("SIGINT", onInterrupt);
      const progress = progressLine(process.stderr.isTTY === true && options.json !== true);
      const ingested = await ingestEvidence({
        store: opened.value.store,
        log: opened.value.log,
        path,
        parse: sandboxParser({ command: deps.parseCommand }),
        claimMediaType: mediaTypeForName,
        label: options.label,
        suppliedBy: options.from,
        includeHidden: options.includeHidden,
        clock: deps.clock,
        signal: stop.signal,
        onProgress: ({ done, total }) => progress.show(done, total),
      });
      progress.clear();
      const indexed =
        ingested.ok && !stop.signal.aborted ? await indexChunks(opened.value) : ok(undefined);
      process.off("SIGINT", onInterrupt);
      const closed = await closeEngagement(opened.value, "exit");
      const failed = [indexed, closed].find((step) => !step.ok);
      const report =
        ingested.ok && failed !== undefined && !failed.ok ? err(failed.error) : ingested;
      writeResult(report, options, renderIngestText);
      if (report.ok && (!report.value.complete || notStored(report.value) > 0)) {
        process.exitCode = EXIT_CODE.user;
      }
    });
}
