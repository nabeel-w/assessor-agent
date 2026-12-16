import { err, ok, type Result } from "@aa/core";
import { confirm, isCancel, password, select, text } from "@clack/prompts";
import { CANCELLED, nonInteractivePrompter, type Prompter } from "#src/prompt/prompter.ts";

/** Prompts draw on stderr, so `--json` output on stdout stays one document. */
const io = { input: process.stdin, output: process.stderr } as const;

const settle = <T>(answer: T): Result<Exclude<T, symbol>> =>
  isCancel(answer) ? err(CANCELLED) : ok(answer as Exclude<T, symbol>);

/**
 * The `aa init` wizard and the unlock prompts, drawn with @clack/prompts (Package decisions).
 * With no terminal on stdin or stderr, nothing is asked: see `nonInteractivePrompter`.
 */
export function clackPrompter(isTerminal: boolean): Prompter {
  if (!isTerminal) return nonInteractivePrompter;
  return {
    interactive: true,
    text: async (options) =>
      settle(
        await text({
          ...io,
          message: options.message,
          ...(options.defaultValue === undefined
            ? {}
            : { defaultValue: options.defaultValue, placeholder: options.defaultValue }),
          ...(options.validate === undefined
            ? {}
            : { validate: (value) => options.validate?.(value ?? options.defaultValue ?? "") }),
        }),
      ),
    async select(options) {
      const picked = settle(
        await select<string>({
          ...io,
          message: options.message,
          options: options.choices.map(({ value, label }) => ({ value, label })),
          ...(options.initialValue === undefined ? {} : { initialValue: options.initialValue }),
        }),
      );
      if (!picked.ok) return picked;
      const choice = options.choices.find(({ value }) => value === picked.value);
      return choice === undefined ? err(CANCELLED) : ok(choice.value);
    },
    password: async (options) => settle(await password({ ...io, message: options.message })),
    confirm: async (options) =>
      settle(
        await confirm({
          ...io,
          message: options.message,
          initialValue: options.initialValue ?? true,
        }),
      ),
  };
}
