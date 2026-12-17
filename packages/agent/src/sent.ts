import type {
  Chunk,
  ChunkId,
  LlmCallContext,
  MemoryItem,
  MemoryItemId,
  PromptVersion,
} from "@aa/core";

/**
 * What a conversation with the model has sent so far: the chunks and memory items whose text it
 * carries. Every model call's audit entry names them (BUILD-SPEC: every request is audited by
 * size and chunk ids, never content), so a call after a tool result names that result's chunks.
 */
export interface Sent {
  add(chunks?: readonly Chunk[], memory?: readonly MemoryItem[]): void;
  /** The memory items sent, in the order they were first sent. */
  memoryItemIds(): MemoryItemId[];
  /** The context of the next call: the prompt version and everything sent so far. */
  context(): LlmCallContext;
}

export function sentTracker(promptVersion: PromptVersion): Sent {
  const chunkIds = new Set<ChunkId>();
  const memoryItemIds = new Set<MemoryItemId>();
  return {
    add(chunks = [], memory = []) {
      for (const chunk of chunks) chunkIds.add(chunk.id);
      for (const item of memory) memoryItemIds.add(item.id);
    },
    memoryItemIds: () => [...memoryItemIds],
    context: () => ({
      promptVersion,
      chunkIds: [...chunkIds],
      memoryItemIds: [...memoryItemIds],
    }),
  };
}
