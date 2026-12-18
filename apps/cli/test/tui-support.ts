import type { Dialog, DialogAnswer, ShellProps, ShellStore } from "@aa/ui";
import type { AppTerminal } from "#src/tui/terminal.ts";
import { NAME } from "./engagement-support.ts";

const WAIT_MS = 10_000;

/** Waits until `ready` holds for the store, polling; throws with what is on screen after 10 s. */
export async function until(store: ShellStore, ready: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!ready()) {
    if (Date.now() > deadline) {
      const shown = store
        .get()
        .entries.map((e) => ("text" in e ? e.text : ""))
        .join("\n");
      throw new Error(
        `waited for ${what}; dialog ${store.get().dialog?.title ?? "none"}; ${shown}`,
      );
    }
    await Bun.sleep(10);
  }
}

/** The assessor at the keyboard: waits for each dialog and answers it as a key press would. */
export interface Assessor {
  readonly store: ShellStore;
  readonly controller: ShellProps["controller"];
  /** Waits for a dialog whose title contains `title`, then answers it. */
  answer(title: string, answer: DialogAnswer): Promise<Dialog>;
  /** Answers the dialog titled `title` with `value`. */
  choose(title: string, value: string | boolean): Promise<Dialog>;
  /** Picks the choice labelled `label` in the select dialog titled `title`. */
  pick(title: string, label: string): Promise<Dialog>;
  /** Waits until the work in hand has ended. */
  idle(): Promise<void>;
  /** The text of every block of the conversation. */
  transcript(): string;
}

export function assessorAt({ store, controller }: ShellProps): Assessor {
  const answer = async (title: string, given: DialogAnswer) => {
    await until(
      store,
      () => store.get().dialog?.title.includes(title) === true,
      `the ${title} dialog`,
    );
    const dialog = store.get().dialog;
    if (dialog === null) throw new Error("the dialog went away");
    controller.answer(dialog.id, given);
    return dialog;
  };
  return {
    store,
    controller,
    answer,
    choose: (title, value) => answer(title, { ok: true, value }),
    async pick(title, label) {
      await until(
        store,
        () => store.get().dialog?.title.includes(title) === true,
        `the ${title} list`,
      );
      const dialog = store.get().dialog;
      const choice =
        dialog?.kind === "select" ? dialog.choices.find((c) => c.label === label) : undefined;
      if (dialog === null || choice === undefined) throw new Error(`no ${label} in ${title}`);
      controller.answer(dialog.id, { ok: true, value: choice.value });
      return dialog;
    },
    idle: () =>
      until(
        store,
        () => store.get().busy === null && store.get().dialog === null,
        "the work to end",
      ),
    transcript: () =>
      store
        .get()
        .entries.map((e) =>
          [e.kind === "output" ? e.title : "", "text" in e ? e.text : ""].join("\n"),
        )
        .join("\n"),
  };
}

/**
 * A terminal for `aa tui` with no screen: `drive` plays the assessor against the app's store and
 * controller, then the app runs until it is closed.
 */
export function drivenTerminal(
  drive: (assessor: Assessor) => Promise<void>,
): AppTerminal & { failure(): unknown } {
  let failure: unknown;
  return {
    interactive: true,
    failure: () => failure,
    async show(props) {
      try {
        await drive(assessorAt(props));
      } catch (error) {
        failure = error;
        props.controller.quit();
      }
      await until(props.store, () => props.store.get().closed, "the app to close");
    },
  };
}

/** Waits until the synthetic engagement is open and nothing is running. */
export async function opened(a: Assessor): Promise<void> {
  await until(a.store, () => a.store.get().header.title === NAME, "the engagement to open");
  await a.idle();
}
