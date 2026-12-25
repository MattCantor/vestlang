// Cuts pieces out of the GitHub workflow files so tests can check how they are
// wired. No YAML parser: blocks are matched as text, by indentation. Comments are
// dropped first, so nothing matches on what a comment merely mentions.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workflows = join(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../.."),
  ".github/workflows",
);

const indentOf = (line: string) => line.length - line.trimStart().length;

/**
 * From the one line reading `header` (at `indent` spaces) to the next line
 * indented no deeper, or the end.
 */
function block(text: string, header: string, indent: number): string {
  const lines = text.split("\n");
  const wanted = " ".repeat(indent) + header;
  const start = lines.indexOf(wanted);
  if (start === -1) throw new Error(`no "${wanted}" in the workflow`);
  const end = lines.findIndex(
    (line, i) => i > start && line.trim() !== "" && indentOf(line) <= indent,
  );
  return lines
    .slice(start, end === -1 ? lines.length : end)
    .join("\n")
    .trimEnd();
}

/** One job of a workflow file, comments removed. */
export function jobBlock(workflow: string, job: string): string {
  const text = readFileSync(join(workflows, workflow), "utf8")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
  return block(text, `${job}:`, 2);
}

/** A key directly under a job, such as `permissions`, with everything below it. */
export function jobKey(job: string, key: string): string {
  return block(job, `${key}:`, 4);
}

/** The step of a job with this name. */
export function stepBlock(job: string, name: string): string {
  return block(job, `- name: ${name}`, 6);
}
