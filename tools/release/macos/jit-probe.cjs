// JIT probe for the macOS release jobs (docs/release.md, Decisions). Run through a binary's
// embedded Bun: BUN_BE_BUN=1 aa -e "$(cat tools/release/macos/jit-probe.cjs)". Exits 0 only if
// JavaScriptCore's DFG JIT compiles a hot function; numberOfDFGCompiles returns 1000000 when the
// JIT is off, and without JIT memory JavaScriptCore silently falls back to its interpreter.
const { numberOfDFGCompiles } = require("bun:jsc");
const f = (a) => a + 1;
for (let i = 0; i < 1e8 && numberOfDFGCompiles(f) === 0; i++) f(i);
const n = numberOfDFGCompiles(f);
console.log(`DFG compiles: ${n}`);
process.exit(n > 0 && n < 1000000 ? 0 : 1);
