/**
 * The prompt files, embedded with `with { type: "text" }`: Bun gives the import as the file's
 * text, compiled into the binary.
 */
declare module "*.md" {
  const text: string;
  export default text;
}
