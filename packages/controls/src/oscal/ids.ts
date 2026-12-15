import { IsmId } from "@aa/core";

/** OSCAL writes ISM ids in lower case (`ism-1507`); `aa` uses `ISM-1507`. */
export function ismIdFromOscal(id: string): IsmId | undefined {
  const parsed = IsmId.safeParse(id.toUpperCase());
  return parsed.success ? parsed.data : undefined;
}
