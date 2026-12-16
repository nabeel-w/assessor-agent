// Compiled by compiled.test.ts with the product's build options (#77 items 1 and 2): Ink imports
// react-devtools-core, which is not installed, and Ink and yoga-layout use top-level await, as
// this entry does too.
import { renderToString, Text } from "ink";

const line = await Promise.resolve(renderToString(<Text>ink rendered</Text>));
process.stdout.write(`${line}\n`);
