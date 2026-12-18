import {
  Box,
  type DOMElement,
  Text,
  useAnimation,
  useApp,
  useBoxMetrics,
  useInput,
  usePaste,
  useWindowSize,
} from "ink";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ReviewScreen } from "#src/review/ReviewScreen.tsx";
import { BusyView, FooterBar, HeaderBar, HelpView } from "#src/shell/Chrome.tsx";
import { Composer, Palette } from "#src/shell/Composer.tsx";
import { actionText, prepare, SHORTCUTS, slashMatches, submitted } from "#src/shell/commands.ts";
import { FOOTER_KEYS } from "#src/shell/copy.ts";
import { DialogView } from "#src/shell/DialogView.tsx";
import {
  browse,
  EMPTY_EDITOR,
  EMPTY_HISTORY,
  editKey,
  editorOf,
  insert,
  remember,
} from "#src/shell/editor.ts";
import { appKeyOf } from "#src/shell/ink-keys.ts";
import { transcriptLines, viewLines } from "#src/shell/layout.ts";
import { type SelectState, selectKey, selectState } from "#src/shell/select.ts";
import type { ShellStore } from "#src/shell/store.ts";
import { LineText, styleOf } from "#src/shell/theme.tsx";
import type { ActionSpec, FieldValues, ShellController } from "#src/shell/types.ts";

/** The longest line the input box takes: `aa ask`'s limit. */
export const MAX_INPUT_CHARS = 2000;
/** The most slash commands listed above the input box. */
const SLASH_ROWS = 6;

export interface ShellProps {
  readonly store: ShellStore;
  readonly controller: ShellController;
  /** False with NO_COLOR or without a colour terminal. */
  readonly color: boolean;
  /** The clock for timers; tests fix it. */
  readonly now?: () => number;
}

type Overlay =
  | { readonly kind: "palette"; readonly list: SelectState<ActionSpec> }
  | { readonly kind: "form"; readonly action: ActionSpec; readonly values: FieldValues }
  | { readonly kind: "help" };

/**
 * The interactive app (P12, `aa tui`): the header, the conversation, the work in hand, the input
 * box (or the dialog the work asks) and the footer, in one screen. It keeps only what it draws;
 * everything it does goes to `controller`, and everything it shows comes from `store`.
 */
export function Shell({ store, controller, color, now = Date.now }: ShellProps) {
  const state = useSyncExternalStore(store.subscribe, store.get);
  const { exit } = useApp();
  const { rows, columns } = useWindowSize();
  const [editor, setEditor] = useState(EMPTY_EDITOR);
  const [history, setHistory] = useState(EMPTY_HISTORY);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [scroll, setScroll] = useState(0);
  const [slashCursor, setSlashCursor] = useState(0);
  const [note, setNote] = useState<string | undefined>();
  const quitArmed = useRef(false);
  const transcript = useRef<DOMElement>(null);
  const measured = useBoxMetrics(transcript);
  useAnimation({ interval: 1000, isActive: state.lockAt !== null || state.busy !== null });

  const width = columns;
  const paletteRows = Math.max(4, Math.min(14, rows - 12));
  const viewHeight = measured.hasMeasured ? measured.height : Math.max(3, rows - 8);

  useEffect(() => {
    if (state.closed) exit();
  }, [state.closed, exit]);

  const matches = state.dialog === null ? slashMatches(editor.text, state.actions) : [];
  const slashOpen = matches.length > 0 && overlay === null;
  const inMain = state.view.kind === "main" && state.dialog === null && overlay === null;

  const run = (action: ActionSpec, rest: string) => {
    const next = prepare(action, rest);
    if (next.kind === "run") controller.invoke(action.id, next.values);
    if (next.kind === "form") setOverlay({ kind: "form", action, values: next.values });
  };

  const send = (line: string) => {
    const what = submitted(line, state.actions);
    if (what.kind === "nothing") return;
    if (state.busy !== null) return setNote("Wait for the work in hand to finish, or press Esc");
    setHistory((h) => remember(h, line));
    setEditor(EMPTY_EDITOR);
    setScroll(0);
    if (what.kind === "ask") return controller.submit(what.text);
    if (what.kind === "unknown") return setNote(`There is no /${what.name}: type / to see them`);
    if (what.kind === "run") return controller.invoke(what.action.id, what.values);
    setOverlay({ kind: "form", action: what.action, values: what.values });
  };

  const openPalette = () =>
    setOverlay({ kind: "palette", list: selectState(state.actions, paletteRows) });

  usePaste((text) => setEditor((e) => insert(e, text, MAX_INPUT_CHARS)), { isActive: inMain });

  useInput(
    (input, ink) => {
      controller.activity();
      const key = appKeyOf(input, ink);
      setNote(undefined);
      if (key.ctrl && input === "c") {
        if (quitArmed.current) return controller.quit();
        quitArmed.current = true;
        return setNote("Press Ctrl-C again to lock the engagement and quit");
      }
      quitArmed.current = false;
      if (key.ctrl && input === "d" && editor.text === "") return controller.quit();
      if (key.ctrl && input === "k") return openPalette();
      if (key.ctrl && input === "l") return store.clear();
      const shortcut = key.ctrl ? SHORTCUTS[input] : undefined;
      const action = state.actions.find((a) => a.id === shortcut);
      if (action !== undefined) return run(action, "");
      if (input === "?" && editor.text === "") return setOverlay({ kind: "help" });
      if (key.escape) {
        if (state.busy?.cancellable === true) return controller.cancel();
        return setEditor(EMPTY_EDITOR);
      }
      if (key.pageUp) return setScroll((s) => s + Math.max(1, viewHeight - 2));
      if (key.pageDown) return setScroll((s) => Math.max(0, s - Math.max(1, viewHeight - 2)));
      if (key.end && editor.text === "") return setScroll(0);
      if (slashOpen && (key.up || key.down)) {
        const step = key.up ? -1 : 1;
        return setSlashCursor((c) => (c + step + matches.length) % matches.length);
      }
      const chosen = slashOpen ? matches[Math.min(slashCursor, matches.length - 1)] : undefined;
      if (key.tab && chosen !== undefined) return setEditor(editorOf(`/${chosen.slash} `));
      if (key.enter) {
        if (chosen !== undefined && editor.text.slice(1) !== chosen.slash) {
          setEditor(EMPTY_EDITOR);
          return run(chosen, "");
        }
        return send(editor.text);
      }
      if (key.up || key.down) {
        const moved = browse(history, editor.text, key.up ? -1 : 1);
        if (moved !== null) {
          setHistory(moved.history);
          setEditor(editorOf(moved.text));
        }
        return;
      }
      if (key.tab) return;
      setSlashCursor(0);
      setEditor((e) => editKey(e, key, MAX_INPUT_CHARS));
    },
    { isActive: inMain },
  );

  useInput(
    (input, ink) => {
      controller.activity();
      if (overlay?.kind === "help") return setOverlay(null);
      if (overlay?.kind !== "palette") return;
      const step = selectKey(overlay.list, appKeyOf(input, ink), actionText);
      if (step.kind === "cancel") return setOverlay(null);
      if (step.kind === "state") return setOverlay({ kind: "palette", list: step.state });
      setOverlay(null);
      run(step.item, "");
    },
    {
      isActive:
        state.view.kind === "main" &&
        state.dialog === null &&
        (overlay?.kind === "palette" || overlay?.kind === "help"),
    },
  );

  if (state.view.kind === "review") {
    return <ReviewScreen {...state.view.props} onQuit={() => controller.closeView()} />;
  }

  const slashRows = slashOpen ? Math.min(SLASH_ROWS, matches.length) : 0;
  const lines = transcriptLines(state.entries, width - 2);
  const view = viewLines(lines, viewHeight - 1, scroll);
  const hint =
    view.above > 0
      ? `↑ ${view.above} more lines · PgUp/PgDn scroll${view.scroll > 0 ? " · End to follow" : ""}`
      : " ";

  let bottom: ReactNode;
  if (state.dialog !== null) {
    const dialog = state.dialog;
    bottom = (
      <DialogView
        dialog={dialog}
        width={width}
        rows={paletteRows}
        color={color}
        onActivity={() => controller.activity()}
        onAnswer={(answer) => store.answer(dialog.id, answer)}
      />
    );
  } else if (overlay?.kind === "form") {
    const { action, values } = overlay;
    const fields = action.fields.map((field) =>
      values[field.name] === undefined ? field : { ...field, initial: values[field.name] },
    ) as ActionSpec["fields"];
    bottom = (
      <DialogView
        dialog={{ id: -1, kind: "form", title: action.title, fields }}
        width={width}
        rows={paletteRows}
        color={color}
        onActivity={() => controller.activity()}
        onAnswer={(answer) => {
          setOverlay(null);
          if (answer.ok && typeof answer.value === "object") {
            controller.invoke(action.id, answer.value);
          }
        }}
      />
    );
  } else if (overlay?.kind === "palette") {
    bottom = <Palette list={overlay.list} width={width} color={color} />;
  } else if (state.placeholder !== null) {
    bottom = (
      <Composer
        editor={editor}
        placeholder={state.placeholder}
        width={width}
        color={color}
        matches={matches.slice(0, slashRows)}
        cursor={Math.min(slashCursor, Math.max(0, matches.length - 1))}
      />
    );
  }

  return (
    <Box flexDirection="column" width={width} height={rows}>
      <HeaderBar header={state.header} color={color} />
      {overlay?.kind === "help" ? (
        <HelpView color={color} height={Math.max(3, rows - 3)} />
      ) : (
        <Box ref={transcript} flexDirection="column" flexGrow={1} overflow="hidden" paddingX={1}>
          <Text {...styleOf(color, "muted")} wrap="truncate-end">
            {hint}
          </Text>
          {view.lines.map((line, i) => (
            <LineText key={view.above + i} line={line} color={color} />
          ))}
        </Box>
      )}
      {state.busy !== null && overlay?.kind !== "help" && (
        <BusyView busy={state.busy} now={now} color={color} />
      )}
      {overlay?.kind !== "help" && bottom}
      <FooterBar
        keys={keyLine(state, overlay)}
        lockAt={state.lockAt}
        now={now}
        color={color}
        note={note}
      />
    </Box>
  );
}

function keyLine(state: ReturnType<ShellStore["get"]>, overlay: Overlay | null): string {
  if (overlay?.kind === "help") return "Any key returns";
  if (state.dialog !== null || overlay !== null) return "Esc closes";
  if (state.busy?.cancellable === true) return `Esc stops · ${FOOTER_KEYS}`;
  return FOOTER_KEYS;
}
