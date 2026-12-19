import { expect, test } from "bun:test";
import { AaErrorJson } from "@aa/core";
import { newWorld, withOpened } from "./engagement-support.ts";

test("a second aa on an open engagement stops with USER_CONFLICT before it unlocks", async () => {
  const world = await newWorld();
  const { engagementId } = await world.init();
  const unlock = () => world.run(["unlock", "--engagement", engagementId, "--json"]);
  await withOpened(world, engagementId, async () => {
    const second = await unlock();
    expect(second.code).toBe(1);
    const error = AaErrorJson.parse(JSON.parse(second.stdout));
    expect(error.code).toBe("USER_CONFLICT");
    expect(error.message).toBe("The engagement is open in another aa process");
  });
  // Closing the first drops the lock.
  expect((await unlock()).code).toBe(0);
});
