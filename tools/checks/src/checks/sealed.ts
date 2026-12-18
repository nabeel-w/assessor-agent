import { extractImports } from "#src/imports.ts";
import { lex, lexOptionsFor, lineAt } from "#src/lexer.ts";
import type { SourceFile } from "#src/sources.ts";
import { localTarget, withSlashes } from "#src/targets.ts";
import type { Violation } from "#src/types.ts";

/**
 * The audit seal writer (BUILD-SPEC P4): `sealWriterOf` is defined in store.ts and read only by
 * audit.ts, the module behind `@aa/store/audit`, which only `@aa/audit` may import. Inside the
 * store package nothing else may name it, import audit.ts, or re-export all of either module.
 */
const STORE = "packages/store";
const AUDIT_MODULE = `${STORE}/src/audit`;
const DEFINING_MODULE = `${STORE}/src/store`;
const SEAL_WRITER = "sealWriterOf";
const SEAL_WRITER_TOKEN = new RegExp(String.raw`(?<![\w$])${SEAL_WRITER}(?![\w$])`, "g");
const CODE_EXTENSION = /\.(?:[cm]?[jt]sx?)$/;

const moduleOf = (path: string) => path.replace(CODE_EXTENSION, "");

const violation = (file: SourceFile, line: number, message: string): Violation => ({
  file: file.path,
  line,
  rule: "deps/seal-writer",
  message,
});

/** Violations of the seal writer's reach in one file of packages/store's product code. */
export function sealWriterViolations(file: SourceFile): Violation[] {
  if (file.workspace !== STORE || file.area !== "src") return [];
  const self = moduleOf(file.path);
  if (self === AUDIT_MODULE) return [];
  const options = lexOptionsFor(file.path);
  const violations: Violation[] = [];
  if (self !== DEFINING_MODULE) {
    for (const m of lex(file.text, options).bare.matchAll(SEAL_WRITER_TOKEN)) {
      const line = lineAt(file.text, m.index);
      violations.push(violation(file, line, `${SEAL_WRITER} is for src/audit.ts only`));
    }
  }
  for (const ref of extractImports(file.text, options)) {
    if (ref.specifier === null) continue;
    const target = localTarget(file.path, file.workspace, withSlashes(ref.specifier));
    if (target === undefined) continue;
    const module = moduleOf(target);
    if (module === AUDIT_MODULE) {
      violations.push(
        violation(file, ref.line, `"${ref.specifier}" is reached through @aa/store/audit only`),
      );
    } else if (module === DEFINING_MODULE && ref.names?.includes("*")) {
      violations.push(
        violation(file, ref.line, `"${ref.specifier}" re-exports ${SEAL_WRITER}; name each export`),
      );
    }
  }
  return violations;
}
