import { type AuditEvent, fixedClock, ok } from "@aa/core";
import { openStore } from "@aa/store";
import { newSession, tempDataRoot, unwrap } from "@aa/store/testing";
import type { MemoryContext } from "#src/items.ts";

/** Synthetic notes only (guardrail 6). */
export const CLOCK_AT = "2026-12-16T09:30:00Z";

/** An open store, a fixed clock and an audit sink that keeps every event, in order. */
export async function memoryWorld() {
  const session = await newSession();
  const root = await tempDataRoot();
  const store = unwrap(await openStore(root, session));
  const events: AuditEvent[] = [];
  const context: MemoryContext = {
    store,
    clock: fixedClock(CLOCK_AT),
    audit: async (event) => {
      events.push(event);
      return ok(undefined);
    },
  };
  return { session, root, store, events, context };
}
