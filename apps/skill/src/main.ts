import { createReadStream } from "node:fs";
import { text } from "node:stream/consumers";
import { run } from "./runner.js";

// Filled in by the build (see tsdown.config.ts).
declare const __VESTLANG_VERSION__: string;
declare const __VESTLANG_COMMIT__: string;

const { exitCode, stdout, stderr } = await run(process.argv.slice(2), {
  readStdin: () => text(process.stdin),
  // Decoded the same way as stdin, which drops a leading byte-order mark.
  readFile: (path) => text(createReadStream(path)),
  build: { version: __VESTLANG_VERSION__, commit: __VESTLANG_COMMIT__ },
});

process.stdout.write(stdout);
process.stderr.write(stderr);
// Not process.exit(), which can cut off output still being written to a pipe.
process.exitCode = exitCode;
