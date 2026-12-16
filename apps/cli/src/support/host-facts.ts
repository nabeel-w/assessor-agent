import { Arch, BunVersion, Platform, ProductVersion } from "@aa/core";

/** What a host fact is read from; `main.ts` and `aa support` pass the real values. */
export interface HostInput {
  readonly version: string;
  readonly platform: string;
  readonly arch: string;
  readonly bunVersion: string;
}

/** The host facts a crash report or support report may carry; each one only if it is known. */
export interface HostFacts {
  version?: ProductVersion;
  platform?: Platform;
  arch?: Arch;
  bun?: BunVersion;
}

interface Schema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

/** `value` if it passes `schema`, else undefined, so a report never carries an unexpected value. */
export function only<T>(schema: Schema<T>, value: unknown): T | undefined {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** The object without its undefined fields (the schemas' optional fields take no `undefined`). */
export function definedFields<T extends object>(
  fields: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

/** Version, platform, architecture and Bun version, each checked against its closed schema. */
export const hostFacts = (input: HostInput): HostFacts =>
  definedFields({
    version: only(ProductVersion, input.version),
    platform: only(Platform, input.platform),
    arch: only(Arch, input.arch),
    bun: only(BunVersion, input.bunVersion),
  });

/** This process's host input. */
export const processHost = (version: string): HostInput => ({
  version,
  platform: process.platform,
  arch: process.arch,
  bunVersion: Bun.version,
});
