/**
 * Binary files embedded with `with { type: "file" }`: Bun gives the import as the file's path
 * (in `/$bunfs/` when compiled), never its content.
 */
declare module "*.gz" {
  const path: string;
  export default path;
}

declare module "*.png" {
  const path: string;
  export default path;
}
