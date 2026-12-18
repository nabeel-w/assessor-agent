/**
 * The app's keyboard map (P12): the one list the help screen draws and the footer shortens.
 * docs/tui.md copies it for the user guide.
 */
export interface KeyHelp {
  readonly keys: string;
  readonly does: string;
}

export interface KeySection {
  readonly title: string;
  readonly keys: readonly KeyHelp[];
}

export const KEYMAP: readonly KeySection[] = [
  {
    title: "Anywhere",
    keys: [
      { keys: "Ctrl-K", does: "command palette: every action, fuzzy search" },
      { keys: "Ctrl-O", does: "choose the chat or embeddings model" },
      { keys: "Ctrl-S", does: "settings: models, rules, scope, your name" },
      { keys: "Ctrl-R", does: "open the review screen" },
      { keys: "Ctrl-L", does: "clear the conversation (nothing is kept)" },
      { keys: "? (empty input)", does: "this help" },
      { keys: "Esc", does: "stop the work in hand, where it can stop; close a panel" },
      { keys: "Ctrl-D (empty input), Ctrl-C twice", does: "lock the engagement and quit" },
    ],
  },
  {
    title: "Input box",
    keys: [
      { keys: "Enter", does: "ask the model about the evidence, or run a /command" },
      { keys: "/", does: "commands: type to narrow, Tab completes, ↑↓ choose" },
      { keys: "↑ ↓", does: "earlier questions (kept in memory only)" },
      { keys: "PgUp PgDn", does: "scroll the conversation; End follows the newest" },
      { keys: "Ctrl-A Ctrl-E, Home End", does: "start or end of the line" },
      { keys: "Ctrl-W, Alt-Backspace", does: "delete the word before the cursor" },
      { keys: "Ctrl-U", does: "delete to the start of the line" },
      { keys: "Alt-B Alt-F, Ctrl-← Ctrl-→", does: "move a word back or forward" },
    ],
  },
  {
    title: "Lists, dropdowns and forms",
    keys: [
      { keys: "type", does: "narrow a list (fuzzy)" },
      { keys: "↑ ↓, Ctrl-P Ctrl-N, PgUp PgDn", does: "move" },
      { keys: "Enter", does: "choose, or run a form" },
      { keys: "Tab, Shift-Tab", does: "next or previous form field" },
      { keys: "← → or Space", does: "change a choice or a yes/no field" },
    ],
  },
];

/** The footer's short key line while the input box has the keys. */
export const FOOTER_KEYS =
  "⏎ ask · / commands · ^K palette · ^O model · ^S settings · ^R review · ? help";
