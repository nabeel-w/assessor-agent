import {
  type IsmId,
  map,
  normaliseIsmId,
  ok,
  type PlainDate,
  type Result,
  type RfiReport,
} from "@aa/core";
import { type Command, InvalidArgumentError } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP, parseDate } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { type ExportTarget, OUT_HELP, parseOut } from "#src/rules/export.ts";
import { renderRfiText } from "#src/rules/render.ts";
import { changeRequest, raiseRequests, requestOf, rfiReport } from "#src/rules/rfis.ts";
import { today } from "#src/rules/task.ts";

/** Parses one `--control <id>`: an ISM control id, written as clients write them. */
function parseControl(value: string, previous: IsmId[] = []): IsmId[] {
  const ismId = normaliseIsmId(value);
  if (ismId === undefined) throw new InvalidArgumentError("expected an ISM control id");
  return [...previous, ismId];
}

interface EngagementOptions {
  readonly engagement: string;
  readonly dataDir?: string | undefined;
  readonly json?: true | undefined;
}

/** The options every `aa rfi` command takes. */
const withOptions = (command: Command) =>
  command
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP);

/**
 * Runs `change` on the engagement (when given), then prints the log as of `asOf`, as `aa rfi`
 * does after every command, so the assessor sees what changed.
 */
async function act(
  options: EngagementOptions,
  deps: CommandDeps,
  asOf: PlainDate,
  change: (opened: OpenEngagement) => Promise<Result<number>>,
  out?: ExportTarget,
): Promise<void> {
  const dataRoot = dataRootFrom(options.dataDir, deps.env);
  const result = await withEngagement(
    dataRoot,
    options.engagement,
    deps,
    async (opened): Promise<Result<RfiReport>> => {
      const raised = await change(opened);
      return raised.ok ? rfiReport(opened, asOf, raised.value, out) : raised;
    },
  );
  writeResult(result, options, renderRfiText);
}

/** No change: `aa rfi list`. */
const nothing = async (): Promise<Result<number>> => ok(0);

/**
 * `aa rfi [list|add|answer|close] --engagement <id>` (P3-T5; FR-45, FR-25): the engagement's
 * RFI log. `list` (the default) prints every request, numbered RFI-001 on in the order raised,
 * and the chase list on `--as-of` (today by default); `--out` writes both as Markdown or XLSX.
 * `add` raises one request (`--question`, `--control`) or every request `aa gaps` drafts that is
 * not raised yet (`--from-gaps`); `answer` and `close` record the client's answer and close one.
 */
export function registerRfi(program: Command, deps: CommandDeps): void {
  const rfi = program.command("rfi").description("the engagement's requests for information");
  withOptions(rfi.command("list", { isDefault: true }).description("print the log and chase list"))
    .option("--as-of <date>", "the day of the chase list (default: today)", parseDate)
    .option("--out <file>", OUT_HELP, parseOut)
    .action((options) =>
      act(options, deps, options.asOf ?? today(deps.clock), nothing, options.out),
    );
  withOptions(rfi.command("add").description("raise a request, or those drafted from the gaps"))
    .option("--question <text>", "the request, in your words")
    .option("--control <id>", "a control the answer would resolve (repeat for more)", parseControl)
    .option("--from-gaps", "raise every request aa gaps drafts that is not raised yet")
    .option("--due <date>", "when the client agreed to answer by", parseDate)
    .option("--raised <date>", "the day it is raised (default: today)", parseDate)
    .action((options) => {
      const raisedAt = options.raised ?? today(deps.clock);
      const request = requestOf(options.question, options.fromGaps === true, options.control ?? []);
      if (!request.ok) return writeResult(request, options, renderRfiText);
      const dates = { raisedAt, due: options.due };
      return act(options, deps, raisedAt, (opened) =>
        raiseRequests(opened, deps, request.value, dates),
      );
    });
  withOptions(rfi.command("answer").description("record the client's answer to a request"))
    .argument("<number>", "the request's number, RFI-001 on")
    .requiredOption("--answer <text>", "the answer, in your words or the client's")
    .action((number, options) =>
      act(options, deps, today(deps.clock), async (opened) =>
        map(
          await changeRequest(opened, number, { status: "answered", answer: options.answer }),
          () => 0,
        ),
      ),
    );
  withOptions(rfi.command("close").description("close a request"))
    .argument("<number>", "the request's number, RFI-001 on")
    .option("--answer <text>", "the answer, if it was not recorded yet")
    .option("--on <date>", "the day it closed (default: today)", parseDate)
    .action((number, options) => {
      const closedAt = options.on ?? today(deps.clock);
      const change = { status: "closed", answer: options.answer, closedAt } as const;
      return act(options, deps, closedAt, async (opened) =>
        map(await changeRequest(opened, number, change), () => 0),
      );
    });
}
