import {
  aaError,
  err,
  type IsmId,
  ok,
  type PlainDate,
  type Result,
  type Rfi,
  RfiId,
  type RfiReport,
  type RfiStatus,
} from "@aa/core";
import { loadRfis, numberedRfis, rfiLog } from "@aa/rules";
import { RFIS_TABLE, tableRecord } from "@aa/store";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import { type ExportTarget, exportOutputs } from "#src/rules/export.ts";
import { draftedRequests, runGaps } from "#src/rules/gaps.ts";
import { runRulesTask } from "#src/rules/task.ts";

/**
 * The RFI log of `aa rfi` (FR-45): requests are stored encrypted (`@aa/store`, `rfis`), numbered
 * by the order raised (`numberedRfis`), raised by hand or from the gaps the rules found (FR-25),
 * answered and closed in place, each change audited by id and status, never by its words.
 */

/** A request to raise by hand: its words, the controls it would resolve, when it is due. */
export interface NewRequest {
  readonly question: string;
  readonly ismIds: readonly IsmId[];
}

/** The log and chase list on `asOf`; `--out` writes them with the engine record. */
export async function rfiReport(
  opened: OpenEngagement,
  asOf: PlainDate,
  raised: number,
  out: ExportTarget | undefined,
): Promise<Result<RfiReport>> {
  const run = await runRulesTask(opened, "rfi", [rfiLog], { asOf });
  if (!run.ok) return run;
  const [log] = run.value.rules;
  const outputs = [...run.value.rules, run.value.engineRecord];
  const exported =
    out === undefined ? ok(undefined) : await exportOutputs(opened, "rfi", outputs, out);
  if (!exported.ok) return exported;
  return ok({
    engagementId: opened.store.engagementId,
    asOf,
    raised,
    log: [...(log?.rows ?? [])] as RfiReport["log"],
    chase: [...(log?.findings ?? [])],
    ...(exported.value === undefined ? {} : { exported: exported.value }),
  });
}

const BOTH = aaError("USER_INVALID_ARGUMENT", "Give --question or --from-gaps, not both");
const NEITHER = aaError(
  "USER_INVALID_ARGUMENT",
  "Give the request with --question, or --from-gaps",
);

/**
 * Raises `request`, or with none every request drafted from the gaps that is not raised yet (the
 * same words), on `raisedAt`; records `rfi.raised`. Returns how many were raised.
 */
export async function raiseRequests(
  opened: OpenEngagement,
  deps: CommandDeps,
  request: NewRequest | undefined,
  dates: { readonly raisedAt: PlainDate; readonly due?: PlainDate | undefined },
): Promise<Result<number>> {
  let wanted: NewRequest[] = request === undefined ? [] : [request];
  if (request === undefined) {
    const run = await runGaps(opened, deps, dates.raisedAt);
    if (!run.ok) return run;
    const stored = await loadRfis(opened.store);
    if (!stored.ok) return stored;
    const asked = new Set(stored.value.map((rfi) => rfi.question));
    wanted = draftedRequests(run.value.rules).filter((draft) => !asked.has(draft.question));
  }
  const rfis: Rfi[] = wanted.map(({ question, ismIds }) => ({
    id: RfiId.generate(),
    ismIds: [...ismIds],
    question,
    status: "open",
    raisedAt: dates.raisedAt,
    ...(dates.due === undefined ? {} : { due: dates.due }),
  }));
  if (rfis.length === 0) return ok(0);
  const stored = await opened.store.insertAll(rfis.map((rfi) => tableRecord(RFIS_TABLE, rfi)));
  if (!stored.ok) return stored;
  const audited = await opened.log.append("assessor", {
    action: "rfi.raised",
    payload: { rfis: rfis.length, fromGaps: request === undefined },
  });
  return audited.ok ? ok(rfis.length) : audited;
}

/** `--question` or `--from-gaps`, exactly one. */
export function requestOf(
  question: string | undefined,
  fromGaps: boolean,
  ismIds: readonly IsmId[],
): Result<NewRequest | undefined> {
  if (question !== undefined && fromGaps) return err(BOTH);
  if (question === undefined && !fromGaps) return err(NEITHER);
  return ok(question === undefined ? undefined : { question, ismIds });
}

const NO_SUCH = aaError("USER_NOT_FOUND", "No request for information has that number");
const CLOSED = aaError("USER_CONFLICT", "That request is closed already");

/** A change to one request: its new status, and the answer and closing date it brings. */
export interface RfiChange {
  readonly status: Exclude<RfiStatus, "open">;
  readonly answer?: string | undefined;
  readonly closedAt?: PlainDate | undefined;
}

/** Answers or closes the request numbered `number` (`RFI-003`) in place; records `rfi.updated`. */
export async function changeRequest(
  opened: OpenEngagement,
  number: string,
  change: RfiChange,
): Promise<Result<void>> {
  const stored = await loadRfis(opened.store);
  if (!stored.ok) return stored;
  const found = numberedRfis(stored.value).find((item) => item.number === number.toUpperCase());
  if (found === undefined) return err(NO_SUCH);
  if (found.rfi.status === "closed") return err(CLOSED);
  const answer = change.answer ?? found.rfi.answer;
  const updated: Rfi = {
    ...found.rfi,
    status: change.status,
    ...(answer === undefined ? {} : { answer }),
    ...(change.closedAt === undefined ? {} : { closedAt: change.closedAt }),
  };
  const written = await opened.store.update(RFIS_TABLE, updated);
  if (!written.ok) return written;
  const audited = await opened.log.append("assessor", {
    action: "rfi.updated",
    payload: { rfiId: updated.id, status: updated.status },
  });
  return audited.ok ? ok(undefined) : audited;
}
