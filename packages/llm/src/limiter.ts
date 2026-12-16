/** Runs at most `parallel` tasks at once, the rest in arrival order (SR-9). */
export interface Limiter {
  run<T>(task: () => Promise<T>): Promise<T>;
}

/** One model request at a time per engagement by default (BUILD-SPEC, Concurrency). */
export const DEFAULT_PARALLEL = 1;

export function createLimiter(parallel: number = DEFAULT_PARALLEL): Limiter {
  const slots = Number.isSafeInteger(parallel) && parallel > 0 ? parallel : DEFAULT_PARALLEL;
  let active = 0;
  const waiting: (() => void)[] = [];
  /** A finished task hands its slot straight to the next waiting one, so none can jump the queue. */
  const release = () => {
    const next = waiting.shift();
    if (next === undefined) active -= 1;
    else next();
  };
  const acquire = (): Promise<void> => {
    if (active < slots) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push(resolve));
  };
  return {
    async run(task) {
      await acquire();
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
}
