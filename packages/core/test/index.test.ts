import { expect, test } from "bun:test";
import { PACKAGE } from "../src/index.ts";

test("core package is importable", () => {
  expect(PACKAGE).toBe("@aa/core");
});
