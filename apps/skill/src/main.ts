import { createReadStream } from "node:fs";
import { text } from "node:stream/consumers";
import { crash, run } from "./runner.js";

// Filled in by the build (see tsdown.config.ts).
declare const __VESTLANG_VERSION__: string;
declare const __VESTLANG_COMMIT__: string;

// The last resort for anything run() can't catch, such as a failed write. Only
// once: a failure while reporting a failure is left to Node, which exits.
process.once("uncaughtException", (err) => {
  const { exitCode, stderr } = crash("unexpected failure", err);
  process.exitCode = exitCode;
  process.stderr.write(stderr);
});

// A reader that stops early, like `head`, isn't a failure.
process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code !== "EPIPE") throw err;
});

// When stderr itself can't be written there is nowhere left to say so. The exit
// code still tells the caller.
process.stderr.on("error", () => {});

const { exitCode, stdout, stderr } = await run(process.argv.slice(2), {
  readStdin: () => text(process.stdin),
  // Decoded the same way as stdin, which drops a leading byte-order mark.
  readFile: (path) => text(createReadStream(path)),
  build: { version: __VESTLANG_VERSION__, commit: __VESTLANG_COMMIT__ },
});

// Even an empty write can fail, so a stream with nothing to say is left alone.
if (stdout) process.stdout.write(stdout);
if (stderr) process.stderr.write(stderr);
// Not process.exit(), which can cut off output still being written to a pipe.
process.exitCode = exitCode;
