import {
  ok,
  type Result,
  type RuleFinding,
  type RuleId,
  type RuleSetting,
  type RulesEngine,
} from "@aa/core";
import type { RuleInput } from "#src/input.ts";

/**
 * The shape every deterministic rule shares (FR-40 to FR-50). A rule is one file that calls
 * `defineRule`: it reads the `RuleInput`, never a model, and returns its rows (the register or
 * list it builds) and its findings. The framework adds the engine record (FR-50) and the table the
 * Markdown and XLSX views print.
 */

/** A value one cell of a view holds; `undefined` prints as an empty cell. */
export type Cell = string | number | boolean | undefined;

/** One column of a rule's table: its header and how to read a row's cell. */
export interface Column<Row> {
  readonly header: string;
  readonly cell: (row: Row) => Cell;
}

/** A rule's rows as the views print them: headers, then one array of cells per row. */
export interface Table {
  readonly headers: readonly string[];
  readonly rows: readonly (readonly Cell[])[];
}

/** A finding before the framework stamps its rule id on it; `kind` is one of the rule's kinds. */
export type FindingDraft<Kind extends string> = Omit<RuleFinding, "ruleId" | "kind"> & {
  readonly kind: Kind;
};

/** What a rule's `evaluate` returns. */
export interface Evaluation<Row, Kind extends string> {
  readonly rows: readonly Row[];
  readonly findings: readonly FindingDraft<Kind>[];
}

/**
 * What a rule's `evaluate` gets besides its input: the outputs of the rules that ran before it in
 * the same task, for a rule that combines them (the gap requests).
 */
export type EarlierOutputs = readonly RuleOutput[];

/** `RuleInput` with the settings `Needs` given, as a rule that needs them is evaluated with. */
export type InputWith<Needs extends RuleSetting> = RuleInput & {
  readonly [K in Needs]-?: NonNullable<RuleInput[K]>;
};

/** What a rule file gives `defineRule`. */
export interface RuleSpec<Row, Kind extends string, Needs extends RuleSetting = never> {
  readonly id: RuleId;
  /** Bump when a change could change the rule's output; it is part of the engine record. */
  readonly version: number;
  /** The rule's output as a heading: "Evidence register". */
  readonly title: string;
  /** The kinds of finding it makes, as the pack's labels name them (`RULE_FINDING_KINDS`). */
  readonly kinds: readonly Kind[];
  readonly columns: readonly Column<Row>[];
  /**
   * The setting the rule cannot run without. When the input does not give it, the rule is skipped:
   * no rows, no findings, and `skippedFor` names it (owner's decision on #141), never a guess.
   */
  readonly needs?: Needs;
  readonly evaluate: (
    input: InputWith<Needs>,
    earlier: EarlierOutputs,
  ) => Result<Evaluation<Row, Kind>> | Promise<Result<Evaluation<Row, Kind>>>;
}

/** A rule's typed result: its rows and findings, the engine that made them, and their table. */
export interface RuleOutput<Row = unknown> {
  readonly ruleId: RuleId;
  readonly title: string;
  readonly engine: RulesEngine;
  readonly rows: readonly Row[];
  readonly findings: readonly RuleFinding[];
  readonly table: Table;
  /** Set when the rule was skipped: the setting it needs and was not given. */
  readonly skippedFor?: RuleSetting;
  /** Set when the rule threw: it has no rows or findings, and the task went on without them. */
  readonly failed?: true;
}

/** A rule, ready to run. */
export interface Rule<Row = unknown> {
  readonly id: RuleId;
  readonly title: string;
  readonly engine: RulesEngine;
  run(input: RuleInput, earlier?: EarlierOutputs): Promise<Result<RuleOutput<Row>>>;
}

/** `columns` applied to `rows`. */
export const tableOf = <Row>(columns: readonly Column<Row>[], rows: readonly Row[]): Table => ({
  headers: columns.map((column) => column.header),
  rows: rows.map((row) => columns.map((column) => column.cell(row))),
});

/**
 * Makes a rule from its spec; its output records the rules engine, the rule id and version. A rule
 * whose `needs` the input leaves out is skipped without being evaluated.
 */
export function defineRule<Row, Kind extends string, Needs extends RuleSetting = never>(
  spec: RuleSpec<Row, Kind, Needs>,
): Rule<Row> {
  const engine: RulesEngine = { kind: "rules", ruleId: spec.id, version: spec.version };
  const output = (rows: readonly Row[], findings: readonly FindingDraft<Kind>[]) => ({
    ruleId: spec.id,
    title: spec.title,
    engine,
    rows,
    findings: findings.map((finding) => ({ ruleId: spec.id, ...finding })),
    table: tableOf(spec.columns, rows),
  });
  return {
    id: spec.id,
    title: spec.title,
    engine,
    async run(input, earlier = []) {
      const { needs } = spec;
      if (needs !== undefined && input[needs] === undefined) {
        return ok({ ...output([], []), skippedFor: needs });
      }
      const evaluated = await spec.evaluate(input as InputWith<Needs>, earlier);
      if (!evaluated.ok) return evaluated;
      return ok(output(evaluated.value.rows, evaluated.value.findings));
    },
  };
}
