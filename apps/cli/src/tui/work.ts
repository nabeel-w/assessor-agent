import type { LlmPort } from "@aa/core";
import type { BusyStep, ShellStore } from "@aa/ui";
import type { Work } from "#src/tui/action.ts";

/** Runs one piece of work at a time and shows it under the conversation. */
export interface WorkRunner {
  readonly running: () => boolean;
  /** Runs `body` with the busy view up; a thrown error is shown, never its message. */
  run(title: string, cancellable: boolean, body: (work: Work) => Promise<void>): Promise<void>;
  /** Esc: stops cancellable work through its signal. */
  cancel(): void;
}

export const UNEXPECTED =
  "The work stopped on an unexpected error. Run aa support to prepare a report (nothing is sent).";

/** Shown when Esc stops cancellable work: what is done stays done. */
export const STOPPING = "Stopping after the step in hand; what is already done is kept.";

const settle = (steps: readonly BusyStep[], state: "done" | "failed", at: number): BusyStep[] =>
  steps.map((step) => (step.state === "active" ? { ...step, state, endedAt: at } : step));

export function workRunner(store: ShellStore, now: () => number): WorkRunner {
  let stop: AbortController | null = null;
  const patch = (change: (steps: readonly BusyStep[]) => BusyStep[]) =>
    store.set((state) =>
      state.busy === null ? {} : { busy: { ...state.busy, steps: change(state.busy.steps) } },
    );
  const work = (signal: AbortSignal): Work => ({
    signal,
    stage(label) {
      const at = now();
      patch((steps) => [...settle(steps, "done", at), { label, state: "active", startedAt: at }]);
    },
    progress(done, total) {
      store.set((state) =>
        state.busy === null ? {} : { busy: { ...state.busy, progress: { done, total } } },
      );
    },
  });
  return {
    running: () => stop !== null,
    async run(title, cancellable, body) {
      const controller = new AbortController();
      stop = controller;
      store.set({ busy: { title, steps: [], startedAt: now(), cancellable } });
      try {
        await body(work(controller.signal));
      } catch {
        patch((steps) => settle(steps, "failed", now()));
        store.append({ kind: "notice", text: UNEXPECTED, tone: "error" });
      } finally {
        stop = null;
        store.set({ busy: null });
      }
    },
    cancel() {
      if (stop === null || stop.signal.aborted || store.get().busy?.cancellable !== true) return;
      stop.abort();
      store.append({ kind: "notice", text: STOPPING, tone: "warning" });
    },
  };
}

/**
 * The chat model with each call shown as a stage: "Asking <model>" while it runs, then "Checking
 * every quote against its source" while the guards verify what it cited (FR-21). Nothing else
 * changes: the call, its audit entry and its errors are the client's own.
 */
export function stagedPort(port: LlmPort, model: string, work: Work): LlmPort {
  let calls = 0;
  const chat = async (request: Parameters<LlmPort["chat"]>[0]) => {
    calls += 1;
    work.stage(calls === 1 ? `Asking ${model}` : `Asking ${model} again (call ${calls})`);
    const reply = await port.chat(request);
    work.stage("Checking every quote against its source");
    return reply;
  };
  return {
    chat: chat as LlmPort["chat"],
    stream: (request) => port.stream(request),
    embed: (request) => port.embed(request),
  };
}
