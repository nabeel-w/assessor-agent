import { type ModelConfigReport, type ModelRole, ok, type Result } from "@aa/core";
import { ENGAGEMENT_TABLE } from "@aa/store";
import type { HeaderSegment, ShellHeader } from "@aa/ui";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { configReport } from "#src/model/config.ts";
import { shown } from "#src/output.ts";

export const APP_TITLE = "Assessor Agent";

/** One role's model as the header shows it: `model (provider)`, in the warning colour when hosted. */
const modelSegment = (report: ModelConfigReport, role: ModelRole): HeaderSegment => {
  const endpoint = report.config[role];
  const hosted = report.hosted.includes(role);
  return {
    label: role,
    value: `${endpoint.model} (${endpoint.provider}${hosted ? ", hosted" : ""})`,
    tone: hosted ? "warning" : "accent",
  };
};

/** The engagement's name, from its encrypted row; the id stands in when it cannot be read. */
export async function engagementName(opened: OpenEngagement): Promise<Result<string>> {
  const row = await opened.store.get(ENGAGEMENT_TABLE, opened.manifest.id);
  if (!row.ok) return row;
  return ok(row.value === null ? opened.manifest.id : shown(row.value.name));
}

/**
 * The header bar: with an engagement open, its name, classification, ISM release and the chat
 * and embeddings models in force (hosted ones in the warning colour); with none, the app's name.
 * Never a key, and nothing from the evidence.
 */
export function headerOf(opened: OpenEngagement | null, name: string | null): ShellHeader {
  if (opened === null) return { title: APP_TITLE, segments: [] };
  const report = configReport(opened);
  const { manifest } = opened;
  return {
    title: name ?? manifest.id,
    segments: [
      { label: "class", value: manifest.classification, tone: "info" },
      { label: "ISM", value: manifest.ismVersion },
      modelSegment(report, "chat"),
      modelSegment(report, "embeddings"),
    ],
  };
}
