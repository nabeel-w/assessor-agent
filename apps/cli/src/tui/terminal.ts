import type { ShellProps } from "@aa/ui";

/** Where `aa tui` draws the app; tests swap in one that drives the controller themselves. */
export interface AppTerminal {
  /** True when stdin and stdout are both terminals: the app needs keys and a screen. */
  readonly interactive: boolean;
  /** Shows the app until it closes. */
  show(props: ShellProps): Promise<void>;
}
