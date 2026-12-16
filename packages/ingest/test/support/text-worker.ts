/**
 * A stand-in for `aa __parse` in ingest's sandbox tests: the real worker loop around one parser
 * that echoes a file's text, registered for any file. A file whose text starts with `SLOW`
 * never finishes, and one starting `MUCH` sends back more text than a small output limit.
 * Synthetic data only.
 */
import { ok, type ParserPort } from "@aa/core";
import { createParserRegistry, runParseWorker, watchStrayRejections } from "@aa/sandbox";

const echo: ParserPort = {
  mediaType: "application/octet-stream",
  parse: async (bytes) => {
    const text = new TextDecoder().decode(bytes);
    if (text.startsWith("SLOW")) await new Promise(() => setInterval(() => undefined, 1_000));
    const out = text.startsWith("MUCH") ? "synthetic ".repeat(100_000) : text;
    return ok({ mediaType: "text/plain", segments: [{ text: out, lineStart: 1, lineEnd: 1 }] });
  },
};

await runParseWorker(createParserRegistry([echo]), {
  stdin: Bun.stdin.stream(),
  writeStdout: (bytes) => Bun.write(Bun.stdout, bytes),
  strayRejectionSeen: watchStrayRejections(),
});
