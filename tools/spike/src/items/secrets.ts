import { errorMessage, fromChecks, type Outcome, type SpikeItem } from "#src/result.ts";

/** Test-only service; the spike writes one random entry under it and deletes it again. */
const SERVICE = "com.assessor-agent.spike";

/** A KEK as stored (base64 of 32 bytes) and a long hosted-provider API key (Amendment A1). */
const VALUE_LENGTHS = [44, 512] as const;

function randomValue(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Buffer.from(bytes).toString("base64").slice(0, length);
}

/**
 * Bun.secrets round trip: set, read back, overwrite, delete, confirm gone. Values are random,
 * compared in memory and never printed. Windows uses `persist: "local"` as the platform matrix says.
 */
async function roundTrip(name: string): Promise<Record<string, boolean>> {
  const checks: Record<string, boolean> = {};
  for (const length of VALUE_LENGTHS) {
    const value = randomValue(length);
    await Bun.secrets.set({ service: SERVICE, name, value, persist: "local" });
    checks[`read back ${length} chars`] =
      (await Bun.secrets.get({ service: SERVICE, name })) === value;
  }
  checks["delete returns true"] = await Bun.secrets.delete({ service: SERVICE, name });
  checks["gone after delete"] = (await Bun.secrets.get({ service: SERVICE, name })) === null;
  checks["second delete returns false"] = !(await Bun.secrets.delete({ service: SERVICE, name }));
  return checks;
}

/**
 * On Linux without a Secret Service (headless servers, CI), Bun.secrets throws. The spec's
 * fallback is the passphrase wrap (Data security: "On headless Linux ... the KEK wrap is skipped").
 */
function headlessLinux(err: unknown): Outcome | undefined {
  if (process.platform !== "linux") return undefined;
  return {
    status: "workaround",
    detail: `no Secret Service: ${errorMessage(err)}; fallback per spec is passphrase-only unlock (AA_PASSPHRASE_FILE)`,
  };
}

export const secretsItem: SpikeItem = {
  name: "bun-secrets",
  async run() {
    const name = `spike-${Bun.randomUUIDv7()}`;
    try {
      const checks = await roundTrip(name);
      return fromChecks(
        checks,
        `set/get/overwrite/delete round trip, value lengths ${VALUE_LENGTHS.join(" and ")}`,
      );
    } catch (err) {
      return headlessLinux(err) ?? { status: "fail", detail: errorMessage(err) };
    } finally {
      await Bun.secrets.delete({ service: SERVICE, name }).catch(() => false);
    }
  },
};
