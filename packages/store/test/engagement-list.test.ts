import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { engagementPaths, listEngagementIds } from "#src/index.ts";
import { tempDataRoot, unwrap } from "./support/session.ts";

describe("listEngagementIds", () => {
  test("a data root with no engagements folder lists none", async () => {
    expect(unwrap(await listEngagementIds(await tempDataRoot()))).toEqual([]);
  });

  test("lists the engagements with a manifest, sorted, and skips anything else", async () => {
    const dataRoot = await tempDataRoot();
    const [first, second, unfinished] = [
      Bun.randomUUIDv7(),
      Bun.randomUUIDv7(),
      Bun.randomUUIDv7(),
    ];
    for (const id of [second, first]) {
      const paths = unwrap(engagementPaths(dataRoot, id));
      await mkdir(paths.root, { recursive: true });
      await writeFile(paths.manifest, 'id = "x"\n');
    }
    await mkdir(unwrap(engagementPaths(dataRoot, unfinished)).root, { recursive: true });
    await mkdir(join(dataRoot, "engagements", "not-an-id"), { recursive: true });
    await writeFile(join(dataRoot, "engagements", "stray.txt"), "x");
    expect(unwrap(await listEngagementIds(dataRoot)) as string[]).toEqual([first, second].sort());
  });
});
