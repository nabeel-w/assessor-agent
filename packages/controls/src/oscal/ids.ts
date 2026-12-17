import { IsmId } from "@aa/core";

/** OSCAL writes ISM ids in lower case (`ism-1507`); `aa` uses `ISM-1507`. */
export function ismIdFromOscal(id: string): IsmId | undefined {
  const parsed = IsmId.safeParse(id.toUpperCase());
  return parsed.success ? parsed.data : undefined;
}

/**
 * ASD's cyber security principles have OSCAL ids such as `ism-principle-gov-01` (class
 * `ISM-principle`) and are listed in the catalogue and in every baseline profile.
 */
export const isPrincipleId = (id: string): boolean => id.startsWith("ism-principle-");
