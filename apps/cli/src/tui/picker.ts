import type { AaError } from "@aa/core";
import { listEngagementIds } from "@aa/store";
import type { Choice, ShellStore } from "@aa/ui";
import { loadManifest } from "#src/engagement/manifest.ts";
import type { UnlockWith } from "#src/engagement/session.ts";
import { shown } from "#src/output.ts";
import { errorText } from "#src/tui/action.ts";

/** Where the app goes next when no engagement is open. */
export type Next =
  | { readonly kind: "open"; readonly id: string; readonly method: UnlockWith }
  | { readonly kind: "pick" }
  | { readonly kind: "new" }
  | { readonly kind: "quit" };

/** Values no engagement id can take (ids are UUIDs), for the picker's own entries. */
const NEW = "\u0001new";
const QUIT = "\u0001quit";
const OTHER = "\u0001other";
const AGAIN = "\u0001again";
const RECOVERY = "\u0001recovery";

const NEW_CHOICE: Choice = { value: NEW, label: "New engagement…", hint: "aa init" };
const QUIT_CHOICE: Choice = { value: QUIT, label: "Quit" };

/** The plaintext facts of an engagement for the picker: never its name, which is encrypted. */
async function engagementChoice(dataRoot: string, id: string): Promise<Choice> {
  const loaded = await loadManifest(dataRoot, id);
  if (!loaded.ok) return { value: id, label: id, hint: "its engagement.toml cannot be read" };
  const { classification, ismVersion, createdAt } = loaded.value.manifest;
  return {
    value: id,
    label: id,
    hint: `class ${classification} · ISM ${ismVersion} · created ${createdAt.slice(0, 10)}`,
  };
}

/**
 * The engagement picker: every engagement in the data root, then a new one, then quit. Esc quits.
 * The engagements are listed by id and their plaintext facts only.
 */
export async function pickEngagement(store: ShellStore, dataRoot: string): Promise<Next> {
  const listed = await listEngagementIds(dataRoot);
  if (!listed.ok) store.append({ kind: "notice", text: errorText(listed.error), tone: "error" });
  const ids = listed.ok ? listed.value : [];
  const engagements = await Promise.all(ids.map((id) => engagementChoice(dataRoot, id)));
  const message =
    ids.length === 0
      ? `No engagement in ${shown(dataRoot)} yet. Choose New engagement… to set one up: each step explains what it asks.`
      : `${ids.length} engagement${ids.length === 1 ? "" : "s"} in ${shown(dataRoot)}.`;
  const answer = await store.ask({
    kind: "select",
    title: "Choose an engagement",
    message,
    choices: [...engagements, NEW_CHOICE, QUIT_CHOICE],
  });
  if (!answer.ok || answer.value === QUIT) return { kind: "quit" };
  if (answer.value === NEW) return { kind: "new" };
  return typeof answer.value === "string"
    ? { kind: "open", id: answer.value, method: "any" }
    : { kind: "quit" };
}

/** After an unlock that failed: try again, use the recovery code, pick another, or quit. */
export async function afterFailedUnlock(
  store: ShellStore,
  id: string,
  error: AaError,
): Promise<Next> {
  store.append({ kind: "output", title: `Unlock ${id}`, text: errorText(error), tone: "error" });
  return unlockMenu(store, id, "The engagement is still locked.");
}

/** The screen of a locked engagement: unlock it again, with the recovery code, another, or quit. */
export async function unlockMenu(store: ShellStore, id: string, message: string): Promise<Next> {
  const answer = await store.ask({
    kind: "select",
    title: `Engagement ${id}`,
    message,
    choices: [
      { value: AGAIN, label: "Unlock", hint: "the OS keychain, else the passphrase" },
      { value: RECOVERY, label: "Unlock with the recovery code" },
      { value: OTHER, label: "Choose another engagement" },
      QUIT_CHOICE,
    ],
  });
  if (!answer.ok || answer.value === QUIT) return { kind: "quit" };
  if (answer.value === OTHER) return { kind: "pick" };
  return { kind: "open", id, method: answer.value === RECOVERY ? "recovery" : "any" };
}
