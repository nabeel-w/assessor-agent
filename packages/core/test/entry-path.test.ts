import { expect, test } from "bun:test";
import { isCompiledEntryPath } from "#src/entry-path.ts";

test("tells a compiled entry from a source run on every platform", () => {
  expect(isCompiledEntryPath("/$bunfs/root/aa")).toBe(true);
  expect(isCompiledEntryPath("B:\\~BUN\\root\\aa.exe")).toBe(true);
  expect(isCompiledEntryPath("B:/~BUN/root/aa.exe")).toBe(true);
  expect(isCompiledEntryPath("/home/alex/aa/apps/cli/src/main.ts")).toBe(false);
  expect(isCompiledEntryPath("C:\\aa\\apps\\cli\\src\\main.ts")).toBe(false);
});
