import { zeroise } from "#src/zeroise.ts";

const EMPTY = new Uint8Array(0);

/** An error the source threw, kept apart from programmer errors in the code that reads it. */
export class SourceError extends Error {
  constructor(cause: unknown) {
    super("The byte source failed", { cause });
  }
}

/**
 * Reads exact-size blocks from a source that yields byte pieces of any size, such as a
 * `ReadableStream` or `Bun.file(path).stream()`. It holds at most one source piece, so memory
 * stays bounded by the block size plus the source's own piece size. Errors from the source are
 * thrown to the caller as `SourceError`.
 */
export class ByteReader {
  readonly #iterator: AsyncIterator<Uint8Array>;
  #pending: Uint8Array = EMPTY;
  #done = false;

  constructor(source: AsyncIterable<Uint8Array>) {
    this.#iterator = source[Symbol.asyncIterator]();
  }

  async #pull(): Promise<IteratorResult<Uint8Array>> {
    try {
      return await this.#iterator.next();
    } catch (cause) {
      throw new SourceError(cause);
    }
  }

  /** Pulls pieces until one has bytes or the source ends; true when bytes are pending. */
  async #fill(): Promise<boolean> {
    while (this.#pending.byteLength === 0 && !this.#done) {
      const next = await this.#pull();
      if (next.done) this.#done = true;
      else this.#pending = next.value;
    }
    return this.#pending.byteLength > 0;
  }

  /**
   * The next `size` bytes, as a new buffer the caller owns; shorter only when the source has
   * ended. A short block's oversized scratch buffer is zeroised, since it may hold plaintext.
   */
  async read(size: number): Promise<Uint8Array<ArrayBuffer>> {
    const block = new Uint8Array(size);
    let filled = 0;
    while (filled < size && (await this.#fill())) {
      const take = Math.min(size - filled, this.#pending.byteLength);
      block.set(this.#pending.subarray(0, take), filled);
      this.#pending = this.#pending.subarray(take);
      filled += take;
    }
    if (filled === size) return block;
    const short = block.slice(0, filled);
    zeroise(block);
    return short;
  }

  /** True when the source has no more bytes. */
  async atEnd(): Promise<boolean> {
    return !(await this.#fill());
  }

  /** Releases the source early (for a stream, cancels it); a no-op once it has ended. */
  async close(): Promise<void> {
    if (!this.#done) {
      this.#done = true;
      await this.#iterator.return?.();
    }
  }
}
