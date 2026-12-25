import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const BUNDLE = fileURLToPath(
  new URL("../dist/vestlang.mjs", import.meta.url),
);

/** The bundle on its own in a directory outside the repo, as a user would have it. */
export interface Sandbox {
  dir: string;
  /** Runs the bundle there with these arguments. */
  run(args: string[], options?: RunOptions): Promise<Finished>;
  remove(): Promise<void>;
}

interface RunOptions {
  /** Sent as JSON, or as is when it's a string. Left out, stdin stays open. */
  input?: unknown;
  env?: Record<string, string>;
}

interface Finished {
  /** Null when the process was killed for taking too long. */
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** A new directory outside the repo, with no node_modules in it or above it. */
export async function createIsolatedDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "vestlang-skill-"));
  // Guards the premise, in case the temp directory ever sits under a checkout.
  for (let at = dir; at !== dirname(at); at = dirname(at)) {
    if (existsSync(join(at, "node_modules"))) {
      throw new Error(`${dir} is not isolated: ${at} has a node_modules`);
    }
  }
  return dir;
}

/** Runs a script with Node from the given directory. */
export function runScript(
  cwd: string,
  script: string,
  args: string[],
  { input, env }: RunOptions = {},
): Promise<Finished> {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [script, ...args],
      {
        cwd,
        // pnpm points NODE_PATH at the workspace's modules, which would put
        // every dependency back within reach of the bundle.
        env: { ...process.env, NODE_PATH: "", ...env },
        timeout: 20_000,
        killSignal: "SIGKILL",
        maxBuffer: Infinity,
      },
      (_error, stdout, stderr) =>
        resolve({ exitCode: child.exitCode, stdout, stderr }),
    );
    // A refused call can exit before it has read its input.
    child.stdin?.on("error", () => {});
    if (input !== undefined) {
      child.stdin?.end(
        typeof input === "string" ? input : JSON.stringify(input),
      );
    }
  });
}

export async function createSandbox(): Promise<Sandbox> {
  const dir = await createIsolatedDir();
  await cp(BUNDLE, join(dir, "vestlang.mjs"));
  return {
    dir,
    remove: () => rm(dir, { recursive: true, force: true }),
    run: (args, options) => runScript(dir, "vestlang.mjs", args, options),
  };
}
