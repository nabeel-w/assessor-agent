import MsgReaderModule from "@kenjiuno/msgreader";

type MsgReaderClass = typeof MsgReaderModule;

/**
 * msgreader is CommonJS with `exports.default`. Bun's runtime hands the default import the
 * class, but the bundler behind the compiled binary hands it `module.exports`, so a plain
 * default import fails only in the binary (platform spike, decision 0001; issue #77). This
 * accepts either shape.
 */
export function msgReaderClass(mod: MsgReaderClass | { default: MsgReaderClass }): MsgReaderClass {
  return typeof mod === "function" ? mod : mod.default;
}

export const MsgReader = msgReaderClass(MsgReaderModule);
