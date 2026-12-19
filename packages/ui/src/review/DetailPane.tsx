import type { ControlDetails } from "@aa/core";
import { Box, Text } from "ink";
import { type EvidenceLine, evidenceLines } from "#src/review/evidence.ts";
import { hasNewSuggestion } from "#src/review/filter.ts";
import { KEY_HELP } from "#src/review/keys.ts";
import { ACTION_DONE } from "#src/review/labels.ts";
import type { ReviewItem } from "#src/review/types.ts";

/** The longest part of a control's statement shown above its proposal. */
const STATEMENT_CHARS = 300;

interface PaneProps {
  readonly item: ReviewItem | undefined;
  readonly evidenceTop: number;
  readonly height: number;
  readonly color: boolean;
}

/**
 * One evidence line. A cited span is shown inverted with colour, and between `[[` and `]]`
 * without it (NO_COLOR, or a terminal without colour), so it reads the same either way.
 */
function Line({ line, color }: { readonly line: EvidenceLine; readonly color: boolean }) {
  if (line.heading) return <Text bold={color}>{`-- ${line.segments[0]?.text ?? ""}`}</Text>;
  return (
    <Text wrap="truncate-end">
      {line.segments.map((segment, index) => {
        if (!segment.cited) return segment.text;
        if (color)
          return (
            <Text key={index} inverse>
              {segment.text}
            </Text>
          );
        return `[[${segment.text}]]`;
      })}
      {line.segments.length === 0 ? " " : ""}
    </Text>
  );
}

const cut = (text: string, chars: number) =>
  text.length <= chars ? text : `${text.slice(0, chars - 3)}...`;

/** The control's details on one line: what is set, and `-` for what is not. */
function detailsLine(details: ControlDetails): string {
  const who = details.responsibility ?? "-";
  const provider = details.provider === undefined ? "" : ` (${details.provider})`;
  const methods = details.methods.length === 0 ? "-" : details.methods.join(", ");
  const remediation =
    details.remediation === undefined
      ? ""
      : `; remediation: ${details.remediation}${details.remediationDue === undefined ? "" : ` by ${details.remediationDue}`}`;
  const business = details.businessDecision === undefined ? "" : "; business decision recorded";
  return `Details: ${details.implementation ?? "no implementation described"}; responsibility ${who}${provider}; methods ${methods}${remediation}${business}`;
}

/** The selected control: its statement, proposal, decision, details and cited evidence. */
export function DetailPane({ item, evidenceTop, height, color }: PaneProps) {
  if (item === undefined) return <Box height={height} />;
  const { control, proposal, decision, details } = item;
  const lines = evidenceLines(item).slice(evidenceTop, evidenceTop + height);
  return (
    <Box flexDirection="column" flexGrow={1} height={height} overflow="hidden" paddingLeft={1}>
      <Text bold={color}>{control.ismId}</Text>
      <Text>{cut(control.statement, STATEMENT_CHARS)}</Text>
      {proposal === undefined ? (
        <Text>Proposal: none. Run aa map, or press e to set an outcome.</Text>
      ) : (
        <Text>
          {`Proposal (${proposal.status}): ${proposal.outcome ?? "-"}, evidence ${proposal.evidenceQuality ?? "-"}`}
        </Text>
      )}
      {proposal?.rationale !== undefined && <Text>{`Why: ${proposal.rationale}`}</Text>}
      {decision !== undefined && (
        <Text>
          {`Decision: ${ACTION_DONE[decision.action]}, ${decision.outcome}, by ${decision.assessor} at ${decision.at}`}
          {decision.rationale === undefined ? "" : ` (${decision.rationale})`}
        </Text>
      )}
      {details !== undefined && <Text wrap="truncate-end">{detailsLine(details)}</Text>}
      {hasNewSuggestion(item) && (
        <Text>
          A newer proposal is shown as a suggestion; the decision stands until you change it.
        </Text>
      )}
      <Text>{lines.length === 0 ? "Evidence: none cited." : "Evidence ([ and ] scroll):"}</Text>
      {lines.map((line, index) => (
        <Line key={evidenceTop + index} line={line} color={color} />
      ))}
    </Box>
  );
}

/** The key bindings, in place of the detail pane while `?` is held open. */
export function HelpPane({ height }: { readonly height: number }) {
  return (
    <Box flexDirection="column" flexGrow={1} height={height} paddingLeft={1}>
      <Text>Keys (any key returns):</Text>
      {KEY_HELP.map(([keys, what]) => (
        <Text key={keys}>{`${keys.padEnd(14)}${what}`}</Text>
      ))}
    </Box>
  );
}
