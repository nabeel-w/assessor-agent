import { aaError, err, type IndexRebuildReport, ok, type Result } from "@aa/core";
import { rebuildVectorIndex } from "@aa/search";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { type ModelClientDeps, modelClient } from "#src/model/client.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

const NOT_CONFIGURED = aaError(
  "USER_INVALID_ARGUMENT",
  "No embedding model is configured; choose one with aa model set --role embeddings",
);

/** Re-embeds every chunk with the configured embeddings model, and records `index.rebuilt`. */
export async function rebuildIndex(
  opened: OpenEngagement,
  deps: ModelClientDeps,
): Promise<Result<IndexRebuildReport>> {
  if (opened.log.modelConfig === null) return err(NOT_CONFIGURED);
  const client = await modelClient(opened, "embeddings", deps);
  if (!client.ok) return client;
  const { port, endpoint } = client.value;
  const embedded = await rebuildVectorIndex(opened.store, opened.session, port, endpoint.model);
  if (!embedded.ok) return embedded;
  const audited = await opened.log.append("assessor", {
    action: "index.rebuilt",
    payload: { embedded: embedded.value },
  });
  return audited.ok
    ? ok({ engagementId: opened.store.engagementId, embedded: embedded.value })
    : audited;
}

export const renderRebuildText = (report: IndexRebuildReport): string =>
  `Rebuilt the vector index of engagement ${report.engagementId}: embedded ${report.embedded} chunks.\n`;

/**
 * `aa index rebuild --engagement <id> [--data-dir] [--json]` (P3-T2; BUILD-SPEC Vector store):
 * empties the vector index and embeds every chunk again with the configured embeddings model,
 * after a change of model, size or server model made search refuse the vector leg. The keyword
 * index needs no rebuild.
 */
export function registerIndex(program: Command, deps: CommandDeps): void {
  program
    .command("index")
    .description("manage the engagement's search index")
    .command("rebuild")
    .description("embed every chunk again with the configured embeddings model")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        rebuildIndex(opened, deps),
      );
      writeResult(result, options, renderRebuildText);
    });
}
