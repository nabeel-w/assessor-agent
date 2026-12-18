import {
  ok,
  type Result,
  RuleSettingName,
  type RuleSettingsReport,
  type RuleSettingValues,
} from "@aa/core";
import { loadSettings, saveSettings } from "@aa/rules";
import { type Command, Option } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP, parseDate } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { renderSettingsText } from "#src/rules/render.ts";
import { optionOf, readSetting } from "#src/rules/settings-files.ts";

/** The settings read from a file, each `--<name> <file>`; the assessment date is typed in. */
export const FILE_SETTINGS = RuleSettingName.options.filter((name) => name !== "assessmentDate");

/** What each file holds, for `--help`. */
export const FILE_HELP: Readonly<Record<(typeof FILE_SETTINGS)[number], string>> = {
  expectedDocuments: "FR-41 expected documents: [{ documentId, title }]",
  scope: "FR-43 controls in scope (default: the classification's baseline): [ISM ids]",
  columnMappings: "FR-42 confirmed column mappings: [{ path, columns }]",
  lintRules: "FR-48 the firm's lint rule set: { severities, checks }",
  houseStyle: "FR-47 the firm's house style: { templates }",
  interviews: "FR-46 interview questions: [{ role, question, ismIds, bring }]",
  justifications: "FR-47 justification requests: [{ ismId, outcome, values }]",
};

/** Reads every setting a file option names, before anything is unlocked. */
export async function changesOf(
  options: Readonly<Record<string, unknown>>,
): Promise<Result<RuleSettingValues>> {
  const changes: Record<string, unknown> = {};
  if (typeof options.assessmentDate === "string") changes.assessmentDate = options.assessmentDate;
  for (const name of FILE_SETTINGS) {
    const path = options[name];
    if (typeof path !== "string") continue;
    const value = await readSetting(name, path);
    if (!value.ok) return value;
    changes[name] = value.value;
  }
  return ok(changes as RuleSettingValues);
}

/** Stores the settings with `changes` set and `unset` removed; records which changed, by name. */
export async function setSettings(
  opened: OpenEngagement,
  changes: RuleSettingValues,
  unset: readonly RuleSettingName[],
): Promise<Result<RuleSettingsReport>> {
  const stored = await loadSettings(opened.store);
  if (!stored.ok) return stored;
  const { id: _id, ...current } = stored.value ?? { id: undefined };
  const settings = Object.fromEntries(
    Object.entries({ ...current, ...changes }).filter(([name]) => !unset.some((u) => u === name)),
  );
  const changed = RuleSettingName.options.filter(
    (name) => name in changes || (unset.includes(name) && name in current),
  );
  if (changed.length > 0) {
    const saved = await saveSettings(opened.store, settings as RuleSettingValues);
    if (!saved.ok) return saved;
    const audited = await opened.log.append("assessor", {
      action: "rules.settings_changed",
      payload: { settings: changed },
    });
    if (!audited.ok) return audited;
  }
  return ok({ engagementId: opened.store.engagementId, settings, changed });
}

/**
 * `aa rules set|show --engagement <id>` (P3-T5; issues #134, #141): the settings the rules need
 * beyond the evidence, stored encrypted in the engagement. `set` takes the assessment date and a
 * JSON or TOML file for each other setting, checked against its schema, and `--unset` to remove
 * one; `show` prints which are set (`--json`: their values). A rule whose setting is not set is
 * skipped and says so.
 */
export function registerRules(program: Command, deps: CommandDeps): void {
  const rules = program.command("rules").description("the settings of the deterministic rules");
  const set = rules
    .command("set")
    .description("set the rules' settings for the engagement")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--assessment-date <date>", "FR-41 the day of the assessment", parseDate)
    .addOption(
      new Option("--unset <setting...>", "remove these settings").choices(RuleSettingName.options),
    )
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP);
  for (const name of FILE_SETTINGS) set.option(`--${optionOf(name)} <file>`, FILE_HELP[name]);
  set.action(async (options) => {
    const changes = await changesOf(options);
    if (!changes.ok) return writeResult(changes, options, renderSettingsText);
    const dataRoot = dataRootFrom(options.dataDir, deps.env);
    const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
      setSettings(opened, changes.value, options.unset ?? []),
    );
    writeResult(result, options, renderSettingsText);
  });
  rules
    .command("show")
    .description("print the rules' settings for the engagement")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        setSettings(opened, {}, []),
      );
      writeResult(result, options, renderSettingsText);
    });
}
