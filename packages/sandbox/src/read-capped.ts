export type CappedRead =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly reason: "over_limit" | "read_failed" | "aborted" };

/**
 * Reads a whole byte stream into memory, stopping as soon as it passes `maxBytes` or `signal`
 * aborts. The stream is cancelled when it goes over the cap, fails or is aborted, so a pending
 * read never outlives the abort (a process that inherited the pipe cannot hold the reader open);
 * this never throws.
 *
 * The bytes go into one buffer that grows in place (a resizable ArrayBuffer reserves
 * `maxBytes` of address space and commits memory only as it grows), so the whole stream is held
 * once, never as the chunks read plus a combined copy (#86, memory budget).
 */
export async function readCapped(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<CappedRead> {
  const reader = stream.getReader();
  const cancel = () => reader.cancel().catch(() => undefined);
  let buffer: ArrayBuffer;
  try {
    buffer = new ArrayBuffer(0, { maxByteLength: maxBytes });
  } catch {
    await cancel();
    return { ok: false, reason: "read_failed" };
  }
  signal?.addEventListener("abort", cancel, { once: true });
  const bytes = new Uint8Array(buffer);
  let total = 0;
  try {
    for (;;) {
      if (signal?.aborted) {
        await cancel();
        return { ok: false, reason: "aborted" };
      }
      const { done, value } = await reader.read();
      if (signal?.aborted) return { ok: false, reason: "aborted" };
      if (done) break;
      if (total + value.byteLength > maxBytes) {
        await cancel();
        return { ok: false, reason: "over_limit" };
      }
      buffer.resize(total + value.byteLength);
      bytes.set(value, total);
      total += value.byteLength;
    }
  } catch {
    await cancel();
    return signal?.aborted
      ? { ok: false, reason: "aborted" }
      : { ok: false, reason: "read_failed" };
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  return { ok: true, bytes: new Uint8Array(buffer, 0, total) };
}
