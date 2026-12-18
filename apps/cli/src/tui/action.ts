import type { AaError, Result } from "@aa/core";
import type { ActionSpec, FieldValues, ShellStore, ShellView } from "@aa/ui";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";

/** The work in hand, as an action reports it: its stages, its progress and its stop signal. */
export interface Work {
  /** Set by Esc when the action is cancellable. */
  readonly signal: AbortSignal;
  /** Ends the stage in hand (done) and starts `label`. */
  stage(label: string): void;
  progress(done: number, total: number): void;
}

/**
 * What the app does for an action beyond its own work. Lock, switch, destroy and quit happen once
 * the action has ended, so the work in hand is never cut off by its own request.
 */
export interface AppControls {
  /** Redraws the header: the models or the engagement changed. */
  refreshHeader(): void;
  /** Locks the engagement (audited) and shows its unlock screen; `idle` when the idle lock fired. */
  lock(reason?: "manual" | "idle"): void;
  /** Locks the engagement and shows the engagement picker. */
  switchEngagement(): void;
  /** Locks the engagement, then erases it for good once its id is typed and it is unlocked again. */
  destroyEngagement(): void;
  /** Shows the review screen in place of the conversation until the assessor closes it. */
  showView(view: ShellView): Promise<void>;
  /** Locks the engagement (reason exit) and closes the app. */
  quit(): void;
}

/** What an action is given when it runs. */
export interface ActionContext {
  readonly store: ShellStore;
  /** The command dependencies, with the app's prompter and warnings shown as notices. */
  readonly deps: CommandDeps;
  readonly dataRoot: string;
  /** The engagement held open; null only for actions with `engagement: false`. */
  readonly opened: OpenEngagement | null;
  readonly work: Work;
  readonly app: AppControls;
  /** Answers kept for this session only (the assessor's name), never written anywhere. */
  readonly remembered: Map<string, string>;
}

/** The key of the assessor's name in `remembered`. */
export const ASSESSOR_KEY = "assessor";

/** One thing the app can do: its palette entry and form, and how it runs. */
export interface TuiAction extends ActionSpec {
  /** False when the action needs no engagement open (doctor, controls list); true by default. */
  readonly engagement?: boolean;
  /** True when Esc stops it (ingest). */
  readonly cancellable?: boolean;
  /** Runs to its end; results and errors go into the conversation. */
  run(context: ActionContext, values: FieldValues): Promise<void>;
}

/** A field's text, trimmed; "" when empty or not a text field. */
export const textOf = (values: FieldValues, name: string): string => {
  const value = values[name];
  return typeof value === "string" ? value.trim() : "";
};

/** A field's text, or undefined when empty, for an optional option. */
export const optionalText = (values: FieldValues, name: string): string | undefined => {
  const value = textOf(values, name);
  return value === "" ? undefined : value;
};

export const flagOf = (values: FieldValues, name: string): boolean => values[name] === true;

/** An error as the CLI prints it on stderr: its fixed message and code, never its cause. */
export const errorText = (error: AaError): string => `${error.message} (${error.code})`;

/**
 * Shows a command's result in the conversation: the text the CLI prints (its renderer already
 * makes client text terminal-safe), or the error as the CLI prints it. Returns whether it was ok.
 */
export function report<T>(
  store: ShellStore,
  title: string,
  result: Result<T>,
  render: (value: T) => string,
): boolean {
  if (result.ok) {
    store.append({ kind: "output", title, text: render(result.value).trimEnd(), tone: "plain" });
  } else {
    showError(store, title, result.error);
  }
  return result.ok;
}

/** An error in the conversation, as the CLI prints it. */
export const showError = (store: ShellStore, title: string, error: AaError): void =>
  void store.append({ kind: "output", title, text: errorText(error), tone: "error" });
