import { Arch, BunVersion, definedFields, only, Platform, ProductVersion } from "@aa/core";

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
