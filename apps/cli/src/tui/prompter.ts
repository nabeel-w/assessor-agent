import { err, ok, type Result } from "@aa/core";
import type { DialogAnswer, ShellStore } from "@aa/ui";
import { CANCELLED, type Prompter } from "#src/prompt/prompter.ts";

const answerOf = (answer: DialogAnswer): Result<string | boolean | object> =>
  answer.ok ? ok(answer.value) : err(CANCELLED);

const text = (answer: DialogAnswer): Result<string> => {
  const value = answerOf(answer);
  if (!value.ok) return value;
  return typeof value.value === "string" ? ok(value.value) : err(CANCELLED);
};

/**
 * The prompter of the interactive app (P12): every question the existing flows ask (the
 * passphrase, the key source of a model, the `aa init` wizard, the destroy confirmation) shows as
 * a dialog in place of the input box. Esc is a cancel, as Ctrl-C is at a clack prompt. A masked
 * answer is handed straight back and never kept in the store.
 */
export function tuiPrompter(store: ShellStore): Prompter {
  return {
    interactive: true,
    async text({ message, defaultValue, validate }) {
      return text(
        await store.ask({ kind: "text", title: message, initial: defaultValue, validate }),
      );
    },
    async select({ message, choices, initialValue }) {
      const answer = text(
        await store.ask({ kind: "select", title: message, choices, initial: initialValue }),
      );
      if (!answer.ok) return answer;
      const picked = choices.find((choice) => choice.value === answer.value);
      return picked === undefined ? err(CANCELLED) : ok(picked.value);
    },
    async password({ message }) {
      return text(await store.ask({ kind: "text", title: message, mask: true }));
    },
    async confirm({ message, initialValue }) {
      const answer = answerOf(
        await store.ask({
          kind: "confirm",
          title: "Confirm",
          message,
          initial: initialValue ?? true,
        }),
      );
      if (!answer.ok) return answer;
      return typeof answer.value === "boolean" ? ok(answer.value) : err(CANCELLED);
    },
  };
}
