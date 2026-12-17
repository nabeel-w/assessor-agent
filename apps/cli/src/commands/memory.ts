import {
  type AaError,
  aaError,
  err,
  IsmId,
  MAX_SEARCH_HITS,
  MemoryItemId,
  MemoryKind,
  MemoryText,
  ok,
  type Result,
} from "@aa/core";
import { parseQuery } from "@aa/search";
import { type Command, InvalidArgumentError } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import {
  renderAddText,
  renderDeleteText,
  renderEditText,
  renderListText,
  renderMemorySearchText,
} from "#src/memory/render.ts";
import { runAdd, runDelete, runEdit, runList, runMemorySearch } from "#src/memory/run.ts";
import { ENGAGEMENT_HELP, JSON_HELP, parseLimit } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

const parsedBy =
  <T>(schema: { safeParse(value: string): { success: boolean; data?: T } }, expected: string) =>
  (value: string): T => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new InvalidArgumentError(`expected ${expected}`);
    return parsed.data as T;
  };

const parseKind = parsedBy(MemoryKind.exclude(["decision"]), "note, style or rfi");
const parseKindFilter = parsedBy(MemoryKind, "note, decision, style or rfi");
const parseItemId = parsedBy(MemoryItemId, "a memory item id");
const parseIsmId = parsedBy(IsmId, "an ISM id such as ISM-1690");
/** `--control` may be given more than once. */
const addIsmId = (value: string, previous: IsmId[] | undefined): IsmId[] => [
  ...(previous ?? []),
  parseIsmId(value),
];

const CONTROL_HELP = "an ISM control the item is about, such as ISM-1690 (repeat for more)";
const TEXT_HELP = "the item's text; without it, aa asks for it at the terminal";
const NO_TEXT = aaError("USER_INVALID_ARGUMENT", "Give the item's text with --text");
const NOTHING_TO_CHANGE = aaError(
  "USER_INVALID_ARGUMENT",
  "Give the new text with --text, or the controls with --control",
);

/**
 * The item's text: `--text`, else asked at the terminal (so a note need not go through the
 * shell's history); with no terminal, `missing`.
 */
async function textFrom(
  given: string | undefined,
  deps: CommandDeps,
  missing: AaError,
): Promise<Result<string>> {
  if (given !== undefined) return ok(given);
  if (!deps.prompter.interactive) return err(missing);
  return deps.prompter.text({
    message: "Text of the memory item",
    validate: (value) => (MemoryText.safeParse(value).success ? undefined : "Type the text"),
  });
}

interface EngagementOptions {
  readonly engagement: string;
  readonly dataDir?: string | undefined;
  readonly json?: boolean | undefined;
}

/** Runs `use` on the unlocked engagement and prints its result: one session per command. */
async function inEngagement<T>(
  options: EngagementOptions,
  deps: CommandDeps,
  use: (opened: OpenEngagement) => Promise<Result<T>>,
  render: (value: T) => string,
): Promise<void> {
  const dataRoot = dataRootFrom(options.dataDir, deps.env);
  writeResult(await withEngagement(dataRoot, options.engagement, deps, use), options, render);
}

/** The options every `aa memory` command takes. */
function engagementCommand(parent: Command, name: string, description: string) {
  return parent
    .command(name)
    .description(description)
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP);
}

/**
 * `aa memory add|list|search|edit|delete` (P3-T3; BUILD-SPEC Appendix B, Engagement memory):
 * the assessor's notes, house-style rules and RFI answers, and the decisions recorded with their
 * reasons, which the agent reads before proposing. Every item is sealed in the engagement store;
 * every change is audited, a delete before the row goes. Search runs the keyword leg and, with an
 * embeddings model, the vector leg, as `aa search` does.
 */
export function registerMemory(program: Command, deps: CommandDeps): void {
  const memory = program.command("memory").description("manage the engagement's memory");

  engagementCommand(memory, "add", "add a note, house-style rule or RFI answer to memory")
    .option("--kind <kind>", "note, style or rfi", parseKind, "note" as const)
    .option("--control <ism-id>", CONTROL_HELP, addIsmId)
    .option("--text <text>", TEXT_HELP)
    .action(async (options) => {
      const text = await textFrom(options.text, deps, NO_TEXT);
      if (!text.ok) return reportError(text.error, options);
      const request = { kind: options.kind, text: text.value, ismIds: options.control ?? [] };
      await inEngagement(options, deps, (o) => runAdd(o, request, deps.clock), renderAddText);
    });

  engagementCommand(memory, "list", "list the items in memory, oldest first")
    .option("--kind <kind>", "only items of this kind", parseKindFilter)
    .option("--control <ism-id>", "only items about this control (repeat for more)", addIsmId)
    .action(async (options) => {
      const filter = {
        ...(options.kind !== undefined && { kinds: [options.kind] }),
        ...(options.control !== undefined && { ismIds: options.control }),
      };
      await inEngagement(options, deps, (o) => runList(o, filter), renderListText);
    });

  engagementCommand(memory, "search", "search memory by keyword and meaning")
    .argument("<query...>", 'words to find; "quoted words" must appear together')
    .option("--limit <n>", `how many hits to show, 1 to ${MAX_SEARCH_HITS}`, parseLimit, 10)
    .option("--any", "find items with any of the words, not all of them")
    .option("--keyword-only", "search by keyword alone, without the embedding model")
    .option("--kind <kind>", "only items of this kind", parseKindFilter)
    .action(async (words, options) => {
      const query = parseQuery(words.join(" "));
      if (!query.ok) return reportError(query.error, options);
      const request = {
        query: query.value,
        text: words.join(" "),
        limit: options.limit,
        any: options.any === true,
        keywordOnly: options.keywordOnly === true,
        filter: options.kind === undefined ? {} : { kinds: [options.kind] },
      };
      await inEngagement(
        options,
        deps,
        (o) => runMemorySearch(o, request, deps),
        renderMemorySearchText,
      );
    });

  engagementCommand(memory, "edit", "change an item's text or controls")
    .argument("<item-id>", "the memory item's id", parseItemId)
    .option("--text <text>", "the new text")
    .option("--control <ism-id>", "the controls it is about, replacing the old (repeat)", addIsmId)
    .action(async (id, options) => {
      const text =
        options.control === undefined
          ? await textFrom(options.text, deps, NOTHING_TO_CHANGE)
          : ok(options.text);
      if (!text.ok) return reportError(text.error, options);
      const request = { id, text: text.value, ismIds: options.control };
      await inEngagement(options, deps, (o) => runEdit(o, request, deps.clock), renderEditText);
    });

  engagementCommand(memory, "delete", "delete an item from memory (audited)")
    .argument("<item-id>", "the memory item's id", parseItemId)
    .action(async (id, options) => {
      await inEngagement(options, deps, (o) => runDelete(o, id, deps.clock), renderDeleteText);
    });
}
