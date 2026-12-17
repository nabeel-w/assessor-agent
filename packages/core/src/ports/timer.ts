/**
 * Runs a function after a delay; the idle lock's clock (BUILD-SPEC, Runtime rules: sessions lock
 * after 15 minutes idle). Returns a function that cancels it. Tests swap in a timer they fire.
 */
export interface TimerPort {
  after(ms: number, run: () => void): () => void;
}

export const systemTimer: TimerPort = {
  after(ms, run) {
    const handle = setTimeout(run, ms);
    // An armed idle lock must never keep a finished process alive.
    handle.unref?.();
    return () => clearTimeout(handle);
  },
};
