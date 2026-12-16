import { styleText } from "node:util";
import type { CheckStatus } from "@aa/core";
import type { DoctorReport } from "#src/doctor/report.ts";
import { renderModelLines } from "#src/model/render.ts";

const STATUS_STYLE: Record<CheckStatus, "green" | "red" | "yellow" | "dim"> = {
  ok: "green",
  failed: "red",
  not_checked: "yellow",
  skipped: "dim",
};

function row(label: string, value: string): string {
  return `  ${label.padEnd(10)} ${value}\n`;
}

/** Human-readable doctor report. With `color` false the output is plain ASCII text. */
export function renderDoctorText(report: DoctorReport, color: boolean): string {
  const paint = (style: CheckStatus, text: string): string =>
    color ? styleText(STATUS_STYLE[style], text, { validateStream: false }) : text;
  const { os, arch, libc } = report.platform;
  const platform = libc === "not_applicable" ? `${os} ${arch}` : `${os} ${arch} (${libc})`;
  const lines = [
    `aa doctor ${report.version}${report.offline ? " (offline)" : ""}\n`,
    row("platform", paint("ok", platform)),
    row("bun", paint("ok", report.bun)),
    row("data root", paint("ok", `${report.dataRoot.path} (${report.dataRoot.source})`)),
    ...report.checks.map((check) => row(check.name, paint(check.status, check.detail))),
  ];
  if (report.model !== undefined) {
    lines.push(
      `model of engagement ${report.model.engagementId}:\n`,
      renderModelLines(report.model),
    );
  }
  return lines.join("");
}
