import type { EngineRecord, RuleFinding } from "@aa/core";
import { type Table, tableOf } from "#src/rule.ts";

/** What the Markdown and XLSX views share: the engine line and the findings table. */

/** The engine as one line of text: `rules FR-40 v1`, or the model and its prompt version. */
export const engineText = (engine: EngineRecord): string =>
  engine.kind === "rules"
    ? `rules ${engine.ruleId} v${engine.version}`
    : `model ${engine.model} (${engine.promptVersion})`;

/** Every finding as a table, the columns shared by both views. */
export const findingsTable = (findings: readonly RuleFinding[]): Table =>
  tableOf(
    [
      { header: "Rule", cell: (f: RuleFinding) => f.ruleId },
      { header: "Kind", cell: (f) => f.kind },
      { header: "Subject", cell: (f) => f.subject },
      { header: "Files", cell: (f) => f.paths.join("; ") },
      { header: "Quotes", cell: (f) => f.quotes.map((q) => `"${q.quote}" (${q.path})`).join("; ") },
      { header: "Detail", cell: (f) => f.detail },
    ],
    findings,
  );
