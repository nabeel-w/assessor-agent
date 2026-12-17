import { version } from "../package.json" with { type: "json" };

/** Product version, from this app's package.json (the single source of the release version). */
export const VERSION: string = version;
