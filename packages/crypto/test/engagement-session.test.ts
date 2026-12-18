import { describe, expect, test } from "bun:test";
import { EngagementId } from "@aa/core";
import { heldUntilLock, openSession } from "#src/engagement-session.ts";
import { expectErr } from "./support/bytes.ts";
import { randomRoot } from "./support/keys.ts";

const newSession = async () => openSession(EngagementId.generate(), await randomRoot());

describe("EngagementSession.onLock", () => {
  test("calls each listener once, after DK is dropped", async () => {
    const session = await newSession();
    const seen: string[] = [];
    session.onLock(() => seen.push(session.rootKey().ok ? "key still held" : "a"));
    session.onLock(() => seen.push("b"));
    expect(seen).toEqual([]);
    expect(session.lock().ok).toBe(true);
    expect(session.lock().ok).toBe(true);
    expect(seen).toEqual(["a", "b"]);
  });

  test("calls a listener at once when the session is already locked", async () => {
    const session = await newSession();
    session.lock();
    let calls = 0;
    session.onLock(() => calls++);
    expect(calls).toBe(1);
  });

  test("a removed listener is not called", async () => {
    const session = await newSession();
    let calls = 0;
    const remove = session.onLock(() => calls++);
    remove();
    session.lock();
    expect(calls).toBe(0);
  });

  test("a throwing listener neither keeps DK, stops the others nor makes lock() throw", async () => {
    const session = await newSession();
    let later = 0;
    const failure = new Error("listener failed");
    session.onLock(() => {
      throw failure;
    });
    session.onLock(() => later++);
    const locked = session.lock();
    expectErr(locked, "INTERNAL_UNEXPECTED");
    expect(later).toBe(1);
    expect(locked.ok ? [] : (locked.error.cause as AggregateError).errors).toEqual([failure]);
    expectErr(session.rootKey(), "USER_ENGAGEMENT_LOCKED");
    expect(session.lock().ok).toBe(true);
  });
});

describe("heldUntilLock", () => {
  test("hands the value out while unlocked, then clears it once and refuses", async () => {
    const session = await newSession();
    const cleared: number[][] = [];
    const held = heldUntilLock(session, [1, 2], (value) => cleared.push(value));
    expect(held()).toEqual({ ok: true, value: [1, 2] });
    session.lock();
    session.lock();
    expectErr(held(), "USER_ENGAGEMENT_LOCKED");
    expect(cleared).toEqual([[1, 2]]);
  });

  test("a session already locked never hands the value out", async () => {
    const session = await newSession();
    session.lock();
    expectErr(heldUntilLock(session, "key")(), "USER_ENGAGEMENT_LOCKED");
  });
});
