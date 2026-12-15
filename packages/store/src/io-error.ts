import { type AaError, aaError } from "@aa/core";

/** Maps a thrown file-system or SQLite error to INTERNAL_IO with a fixed message; the cause is kept hidden. */
export const ioError =
  (message: string) =>
  (cause: unknown): AaError =>
    aaError("INTERNAL_IO", message, cause);
