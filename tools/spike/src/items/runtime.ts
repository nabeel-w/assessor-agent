import { fromChecks, type SpikeItem } from "#src/result.ts";

/** Platform matrix, build rules: Bun pinned, at least 1.4.4. */
const MIN_BUN = "1.4.4";

export const runtimeItem: SpikeItem = {
  name: "bun-runtime",
  async run() {
    return fromChecks(
      { [`Bun >= ${MIN_BUN}`]: Bun.semver.order(Bun.version, MIN_BUN) >= 0 },
      `Bun ${Bun.version} (${Bun.revision.slice(0, 9)})`,
    );
  },
};
