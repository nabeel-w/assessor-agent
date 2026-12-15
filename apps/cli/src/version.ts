import rootPkg from "../../../package.json" with { type: "json" };

/** Product version, taken from the root package.json at build time. */
export const VERSION: string = rootPkg.version;
