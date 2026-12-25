import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyResources } from "@vestlang/mcp-server/scripts/copy-resources.ts";
import { RESOURCE_SOURCES } from "@vestlang/mcp-server/scripts/resource-sources.ts";
import { zipSync } from "fflate";
import { toolsReference } from "./tools-reference.js";

// Puts the skill folder together around the bundle tsdown has just written, then
// zips it.

const packagePath = (path: string) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url));

const SKILL = packagePath("dist/skill/vestlang");
const REFERENCES = join(SKILL, "references");

// The guides link to one another by docs-site filename, and some ship under
// another name.
const shippedNames = new Map([
  // Not in the source list: the grammar guide ships from a constant, but the
  // other guides link to the docs page on the same subject.
  ["dsl_grammar.md", "grammar.md"],
]);
for (const [name, source] of Object.entries(RESOURCE_SOURCES)) {
  if (source.from === "file") {
    shippedNames.set(basename(source.path), `${name}.md`);
  }
}

const retargetLinks = (markdown: string) =>
  markdown.replace(
    /(?<=\]\(\.\/)[\w-]+\.md(?=[)#])/g,
    (file) => shippedNames.get(file) ?? file,
  );

await rm(SKILL, { recursive: true, force: true });
await mkdir(join(SKILL, "scripts"), { recursive: true });
await cp(packagePath("skill/SKILL.md"), join(SKILL, "SKILL.md"));
await cp(
  packagePath("dist/vestlang.mjs"),
  join(SKILL, "scripts", "vestlang.mjs"),
);

await copyResources(REFERENCES);
for (const file of await readdir(REFERENCES)) {
  const path = join(REFERENCES, file);
  await writeFile(path, retargetLinks(await readFile(path, "utf8")));
}
await writeFile(join(REFERENCES, "tools.md"), toolsReference());

const files: Record<string, Uint8Array> = {};
for (const entry of await readdir(SKILL, {
  recursive: true,
  withFileTypes: true,
})) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const name = path.slice(SKILL.length + 1).replaceAll("\\", "/");
  files[`vestlang/${name}`] = await readFile(path);
}
await writeFile(packagePath("dist/vestlang.zip"), zipSync(files));
