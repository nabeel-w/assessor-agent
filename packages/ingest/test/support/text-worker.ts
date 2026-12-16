/**
 * A stand-in for `aa __parse` in ingest's sandbox tests: the real worker loop around one parser
 * that echoes a file's text, registered for any file. A file whose text starts with `SLOW`
 * never finishes, one starting `MUCH` sends back 1 MB of text and one starting `HUGE` 40 MB.
 * Synthetic data only.
 */
import { ok, type ParserPort } from "@aa/core";
import { createParserRegistry, runParseWorker, watchStrayRejections } from "@aa/sandbox";

const echo: ParserPort = {
  mediaType: "application/octet-stream",
  parse: async (bytes) => {
    const text = new TextDecoder().decode(bytes);
    if (text.startsWith("SLOW")) await new Promise(() => setInterval(() => undefined, 1_000));
    const repeat = text.startsWith("HUGE") ? 4_000_000 : text.startsWith("MUCH") ? 100_000 : 0;
    const out = repeat > 0 ? "synthetic ".repeat(repeat) : text;
    return ok({ mediaType: "text/plain", segments: [{ text: out, lineStart: 1, lineEnd: 1 }] });
  },
};

await runParseWorker(createParserRegistry([echo]), {
  stdin: Bun.stdin.stream(),
  writeStdout: (bytes) => Bun.write(Bun.stdout, bytes),
  strayRejectionSeen: watchStrayRejections(),
});
