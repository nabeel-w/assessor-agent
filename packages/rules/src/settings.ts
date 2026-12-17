import {
  definedFields,
  ok,
  type PlainDate,
  type Result,
  type Rfi,
  type RuleSettings,
  RuleSettingsId,
  type RuleSettingValues,
} from "@aa/core";
import { type EngagementStore, RFIS_TABLE, RULE_SETTINGS_TABLE } from "@aa/store";
import type { RuleSettingsInput } from "#src/input.ts";
import type { CoverageInput } from "#src/rules/control-coverage.ts";

/**
 * The engagement's rule settings and RFI log, stored encrypted through `@aa/store`, and the rule
 * input they make (issues #134 and #141). A setting that is not stored leaves its rule's input
 * out, and the rule is skipped; nothing is guessed.
 */

/** What the settings do not hold: the pinned release, and the day of the RFI chase list. */
export interface RuleContext {
  /** FR-43: the pinned ISM release, earlier releases and the classification; no scope here. */
  readonly coverage?: Omit<CoverageInput, "scope"> | undefined;
  /** FR-45: the day the chase list is drawn up; without it the RFI log is not given. */
  readonly asOf?: PlainDate | undefined;
}

/** The stored settings (the newest row, should there be two), or none set. */
export async function loadSettings(store: EngagementStore): Promise<Result<RuleSettings | null>> {
  const rows = await store.list(RULE_SETTINGS_TABLE);
  return rows.ok ? ok(rows.value.at(-1) ?? null) : rows;
}

/** Stores `values` as the engagement's settings, over the row there is or as the first row. */
export async function saveSettings(
  store: EngagementStore,
  values: RuleSettingValues,
): Promise<Result<RuleSettings>> {
  const stored = await loadSettings(store);
  if (!stored.ok) return stored;
  const settings: RuleSettings = { ...values, id: stored.value?.id ?? RuleSettingsId.generate() };
  const written =
    stored.value === null
      ? await store.insert(RULE_SETTINGS_TABLE, settings)
      : await store.update(RULE_SETTINGS_TABLE, settings);
  return written.ok ? ok(settings) : written;
}

/** Every request for information raised in the engagement. */
export const loadRfis = (store: EngagementStore): Promise<Result<Rfi[]>> => store.list(RFIS_TABLE);

/** The rule input the settings, the RFI log and the context make. */
export function settingsInput(
  settings: RuleSettingValues | null,
  rfis: readonly Rfi[],
  context: RuleContext,
): RuleSettingsInput {
  const { assessmentDate, expectedDocuments, scope, houseStyle, justifications } = settings ?? {};
  return definedFields({
    documentSet:
      assessmentDate === undefined || expectedDocuments === undefined
        ? undefined
        : { assessmentDate, expectedDocuments },
    coverage:
      context.coverage === undefined
        ? undefined
        : { ...context.coverage, ...definedFields({ scope }) },
    columnMappings: settings?.columnMappings,
    lintRules: settings?.lintRules,
    rfiLog: context.asOf === undefined ? undefined : { rfis: [...rfis], asOf: context.asOf },
    interviews: settings?.interviews,
    justifications:
      justifications === undefined
        ? undefined
        : { requests: justifications, ...definedFields({ houseStyle }) },
  });
}
