import type { Env } from "#src/data-root.ts";

/**
 * Colour only on an interactive terminal and only when `NO_COLOR` is unset or empty
 * (https://no-color.org). Anything piped or redirected gets plain text.
 */
export function shouldUseColor(env: Env, isTTY: boolean): boolean {
  const noColor = env.NO_COLOR;
  return isTTY && (noColor === undefined || noColor === "");
}
