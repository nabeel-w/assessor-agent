/**
 * For the parse child only: from now on, a promise rejection nobody handles no longer ends the
 * process, and is recorded instead. Returns whether one has been seen, for
 * `WorkerIo.strayRejectionSeen`, so `runParseWorker` fails a parse during which one happened.
 *
 * A parser library can leave a rejection behind that nothing awaits; PDF.js does on some damaged
 * files, reported in the turn after the parse settles. Ending the child there would lose a
 * finished result, but ignoring every rejection would let one that fires mid-parse pass partial
 * text off as complete. Uncaught exceptions keep Bun's default and still end the child.
 */
export function watchStrayRejections(): () => boolean {
  let seen = false;
  process.on("unhandledRejection", () => {
    seen = true;
  });
  return () => seen;
}
