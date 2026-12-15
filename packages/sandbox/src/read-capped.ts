export type CappedRead =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly reason: "over_limit" | "read_failed" | "aborted" };

/**
 * Reads a whole byte stream into memory, stopping as soon as it passes `maxBytes` or `signal`
 * aborts. The stream is cancelled when it goes over the cap, fails or is aborted, so a pending
 * read never outlives the abort (a process that inherited the pipe cannot hold the reader open);
 * this never throws.
 */
export async function readCapped(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<CappedRead> {
  const reader = stream.getReader();
  const cancel = () => reader.cancel().catch(() => undefined);
  signal?.addEventListener("abort", cancel, { once: true });
  const chunks: Uint8Array[] = [];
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
      total += value.byteLength;
      if (total > maxBytes) {
        await cancel();
        return { ok: false, reason: "over_limit" };
      }
      chunks.push(value);
    }
  } catch {
    await cancel();
    return signal?.aborted
      ? { ok: false, reason: "aborted" }
      : { ok: false, reason: "read_failed" };
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}
