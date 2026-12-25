import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { copyResources } from "@vestlang/mcp-server/scripts/copy-resources.ts";
import { RESOURCES } from "@vestlang/mcp-server/src/resources.ts";
import { TOOLS } from "@vestlang/tools";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { BUNDLE, createIsolatedDir, runScript } from "./bundle.js";
import { MONTHLY_WITH_CLIFF } from "./valid-inputs.js";

const DIST = fileURLToPath(new URL("../dist", import.meta.url));
const SKILL = join(DIST, "skill", "vestlang");
const ZIP = join(DIST, "vestlang.zip");

const readSkillFile = (path: string) => readFile(join(SKILL, path), "utf8");

async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();
}

const allMatches = (text: string, pattern: RegExp) => [
  ...new Set([...text.matchAll(pattern)].map((match) => match[1])),
];

it("the built folder holds the instructions, the runner and the references", async () => {
  expect(await filesUnder(SKILL)).toEqual([
    "SKILL.md",
    "references/ast.md",
    "references/authoring.md",
    "references/common-queries.md",
    "references/evaluation.md",
    "references/examples.md",
    "references/grammar.md",
    "references/spec.md",
    "references/tools.md",
    "scripts/vestlang.mjs",
  ]);
});

it("only the runner mentions MCP resource addresses", async () => {
  const mentions: string[] = [];
  for (const path of await filesUnder(SKILL)) {
    if ((await readSkillFile(path)).includes("vestlang://")) {
      mentions.push(path);
    }
  }
  expect(mentions).toEqual(["scripts/vestlang.mjs"]);
});

describe("SKILL.md", () => {
  let frontmatter: string;
  let body: string;

  beforeAll(async () => {
    const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(
      await readSkillFile("SKILL.md"),
    );
    if (!parts) throw new Error("SKILL.md has no frontmatter");
    [, frontmatter, body] = parts;
  });

  it("has a name and a description a skill loader will take", () => {
    const fields = frontmatter
      .split("\n")
      .map((line) => /^([\w-]+): (.+)$/.exec(line)?.slice(1) ?? [line]);
    expect(fields.map(([key]) => key)).toEqual(["name", "description"]);

    const [[, name], [, description]] = fields;
    expect(name).toBe("vestlang");
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(description).not.toMatch(/[<>]/);
    // Either would end an unquoted YAML value early.
    expect(description).not.toMatch(/: | #/);
  });

  it("stays under 500 lines", () => {
    expect(body.split("\n").length).toBeLessThan(500);
  });

  it("names every reference, and no file that isn't there", async () => {
    const built = await filesUnder(SKILL);
    const named = allMatches(body, /((?:references|scripts)\/[\w.-]*\w)/g);
    expect(built).toEqual(expect.arrayContaining(named));
    expect(named).toEqual(
      expect.arrayContaining(
        built.filter((path) => path.startsWith("references/")),
      ),
    );
  });

  it("names only tools that exist", () => {
    const named = allMatches(body, /\b(vestlang_\w+)/g).filter(
      (name) => name !== "vestlang_x",
    );
    expect(named).not.toHaveLength(0);
    expect(TOOLS.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(named),
    );
  });

  it("shows only flags the runner accepts", async () => {
    const flags = allMatches(body, /(?<![\w-])(--[a-z][\w-]*)/g);
    expect(flags).not.toHaveLength(0);
    for (const flag of flags) {
      // --describe needs a tool; the other flags refuse one.
      const attempts = await Promise.all(
        [[flag], [flag, "vestlang_lint"]].map((args) =>
          runScript(SKILL, "scripts/vestlang.mjs", args),
        ),
      );
      expect(
        attempts.map(({ exitCode }) => exitCode),
        flag,
      ).toContain(0);
    }
  });

  it("gives examples that run as shown", async () => {
    const examples = [
      ...body.matchAll(
        /^node (scripts\/\S+) (vestlang_\w+) <<'JSON'\n([\s\S]*?)\nJSON$/gm,
      ),
    ];
    expect(examples).toHaveLength(body.match(/<<'JSON'/g)?.length ?? 0);
    expect(examples).not.toHaveLength(0);

    const answers: Record<string, unknown> = {};
    for (const [, script, tool, input] of examples) {
      const { exitCode, stdout } = await runScript(SKILL, script, [tool], {
        input,
      });
      expect(exitCode, tool).toBe(0);
      answers[tool] = JSON.parse(stdout);
    }
    // The figures the text around them quotes.
    expect(answers).toMatchObject({
      vestlang_lint: { ok: true, errorFree: true },
      vestlang_evaluate: { ok: true, valid: true, findings: [] },
      vestlang_verify_observations: { matches: true, worstGap: 0 },
      vestlang_evaluate_as_of: {
        summary: { total_vested: 1700, total_unvested: 3100 },
      },
    });
    const { installments } = answers.vestlang_evaluate as {
      installments: { date: string; amount: number }[];
    };
    expect(installments[0]).toMatchObject({ date: "2026-01-15", amount: 1200 });
    expect(installments.at(-1)?.date).toBe("2029-01-15");
    expect(installments.slice(1).map(({ amount }) => amount)).toEqual(
      Array(36).fill(100),
    );
  });

  // The advice on reading an evaluation, and on reading each element of a batch,
  // rests on these answers.
  it("describes how an evaluation reports missing and contradicting events", async () => {
    const grant = { grant_date: "2025-01-01", grant_quantity: 1200 };
    const monthly = "OVER 12 months EVERY 1 month";
    const { exitCode, stdout } = await runScript(
      SKILL,
      "scripts/vestlang.mjs",
      ["vestlang_evaluate"],
      {
        input: [
          `VEST FROM EARLIER OF (DATE 2027-01-01, EVENT ipo) ${monthly}`,
          `VEST FROM EVENT ipo ${monthly}`,
          `VEST FROM DATE 2025-01-01 BEFORE EVENT ipo ${monthly}`,
          "VEST OVER banana",
        ].map((dsl, index) => ({
          ...grant,
          dsl,
          events: index === 2 ? { ipo: "2024-06-01" } : {},
        })),
      },
    );
    expect(exitCode).toBe(0);

    const [dated, undated, dead, malformed] = JSON.parse(stdout);
    const states = (answer: { installments: { state: string }[] }) => [
      ...new Set(answer.installments.map(({ state }) => state)),
    ];
    const missingIpo = [{ type: "EVENT_NOT_YET_OCCURRED", event: "ipo" }];

    expect(dated).toMatchObject({
      pending: true,
      dead: false,
      pendingBlockers: missingIpo,
      absenceAssumptions: [{ eventId: "ipo", consequence: "grid-shift" }],
    });
    expect(dated.absenceAssumptions[0].message).toContain(
      "ipo did not occur before 2027-01-01",
    );
    expect(states(dated)).toEqual(["RESOLVED"]);

    expect(undated).toMatchObject({ pending: true, dead: false });
    expect(undated.pendingBlockers).toMatchObject(missingIpo);
    expect(states(undated)).toEqual(["UNRESOLVED"]);

    expect(dead).toMatchObject({ valid: true, findings: [], dead: true });
    expect(dead.deadBlockers).not.toHaveLength(0);
    expect(states(dead)).toEqual(["IMPOSSIBLE"]);

    expect(malformed.ok).toBe(false);
  });

  it("is right that the example's balance can't confirm the cliff", async () => {
    const { stdout } = await runScript(
      SKILL,
      "scripts/vestlang.mjs",
      ["vestlang_verify_observations"],
      {
        input: {
          dsl: "VEST OVER 48 months EVERY 1 month",
          grant_date: "2025-01-15",
          grant_quantity: 4800,
          observations: [
            { kind: "balance", date: "2026-12-31", unvested: 2500 },
          ],
        },
      },
    );
    expect(JSON.parse(stdout)).toMatchObject({ matches: true, worstGap: 0 });
  });
});

describe("the guides", () => {
  let sources: string;

  beforeAll(async () => {
    sources = await mkdtemp(join(tmpdir(), "vestlang-guides-"));
    await copyResources(sources);
  });
  afterAll(() => rm(sources, { recursive: true, force: true }));

  it("are the MCP server's resources, changed only where a link needs it", async () => {
    const guides = (await readdir(join(SKILL, "references"))).filter(
      (file) => file !== "tools.md",
    );
    expect(guides.sort()).toEqual(RESOURCES.map(({ file }) => file).sort());

    const changed: string[] = [];
    for (const guide of guides) {
      const source = await readFile(join(sources, guide));
      const shipped = await readFile(join(SKILL, "references", guide));
      if (shipped.equals(source)) continue;
      changed.push(guide);
      expect(shipped.toString()).toBe(
        source
          .toString()
          .replaceAll("](./dsl_grammar.md", "](./grammar.md")
          .replaceAll("](./common_queries.md", "](./common-queries.md"),
      );
    }
    expect(changed).toEqual(["authoring.md", "evaluation.md", "examples.md"]);
  });

  it("link only to files that ship with them", async () => {
    const files = await readdir(join(SKILL, "references"));
    const targets: string[] = [];
    for (const file of files) {
      const text = await readSkillFile(`references/${file}`);
      targets.push(
        ...allMatches(text, /\]\((?!\w+:)([^)#\s]+\.md)(?:#[^)]*)?\)/g),
      );
    }
    expect(targets).not.toHaveLength(0);
    expect(files).toEqual(
      expect.arrayContaining(targets.map((target) => normalize(target))),
    );
  });
});

describe("tools.md", () => {
  let intro: string;
  let sections: { name: string; text: string }[];

  beforeAll(async () => {
    const [first, ...rest] = (await readSkillFile("references/tools.md")).split(
      /^## (?=vestlang_)/m,
    );
    intro = first;
    sections = rest.map((section) => {
      const end = section.indexOf("\n");
      return { name: section.slice(0, end), text: section.slice(end) };
    });
  });

  const schemaIn = (text: string): unknown =>
    JSON.parse(/```json\n([\s\S]*?)\n```/.exec(text)?.[1] ?? "");

  // Where a description sends an MCP client to a resource, the skill sends its
  // reader to the file.
  const REWORDED: Record<string, [from: string, to: string]> = {
    vestlang_infer_schedule: [
      "following the recipe at vestlang://docs/authoring. To make",
      "following the recipe at references/authoring.md. To make",
    ],
    vestlang_verify_observations: [
      "follow the recipe at vestlang://docs/authoring. Note",
      "follow the recipe at references/authoring.md. Note",
    ],
  };

  it("has a section for each tool, in the table's order", () => {
    expect(sections.map(({ name }) => name)).toEqual(
      TOOLS.map((tool) => tool.name),
    );
  });

  it("lists every tool at the top", () => {
    expect(allMatches(intro, /^- \[(vestlang_\w+)\]/gm)).toEqual(
      TOOLS.map((tool) => tool.name),
    );
  });

  it.each(TOOLS)("describes $name as the table does", (tool) => {
    const section = sections.find(({ name }) => name === tool.name);
    const [from, to] = REWORDED[tool.name] ?? ["", ""];
    expect(tool.description).toContain(from);

    const [title, description] = (section?.text ?? "").trim().split("\n\n");
    expect(title).toBe(`**${tool.title}**`);
    expect(description).toBe(tool.description.replace(from, to));
    expect(schemaIn(section?.text ?? "")).toEqual(
      z.toJSONSchema(tool.inputSchema, { target: "draft-7", io: "input" }),
    );
  });

  it("gives the schema that --describe prints", async () => {
    const { name, text } = sections[0];
    const { stdout } = await runScript(DIST, BUNDLE, ["--describe", name]);
    expect(JSON.parse(stdout).inputSchema).toEqual(schemaIn(text));
  });
});

describe("the zip, unpacked away from the repo", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await createIsolatedDir();
    const files = unzipSync(await readFile(ZIP));
    for (const [name, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), content);
    }
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  function expectKnownSchedule(stdout: string) {
    const { installments } = JSON.parse(stdout);
    expect(installments).toHaveLength(37);
    expect(installments[0]).toMatchObject({ date: "2026-01-01", amount: 1200 });
    expect(installments.at(-1)).toMatchObject({
      date: "2029-01-01",
      amount: 100,
    });
  }

  it("is the built folder and nothing else", async () => {
    expect(await readdir(dir)).toEqual(["vestlang"]);
    const files = await filesUnder(join(dir, "vestlang"));
    expect(files).toEqual(await filesUnder(SKILL));
    for (const file of files) {
      const unpacked = await readFile(join(dir, "vestlang", file));
      expect(unpacked.equals(await readFile(join(SKILL, file))), file).toBe(
        true,
      );
    }
  });

  it("evaluates a schedule from inside the skill folder", async () => {
    const { exitCode, stdout } = await runScript(
      join(dir, "vestlang"),
      "scripts/vestlang.mjs",
      ["vestlang_evaluate"],
      { input: MONTHLY_WITH_CLIFF },
    );
    expect(exitCode).toBe(0);
    expectKnownSchedule(stdout);
  });

  it("evaluates an input file from another directory", async () => {
    const elsewhere = await createIsolatedDir();
    try {
      await writeFile(
        join(elsewhere, "input.json"),
        JSON.stringify(MONTHLY_WITH_CLIFF),
      );
      const { exitCode, stdout } = await runScript(
        elsewhere,
        join(dir, "vestlang", "scripts", "vestlang.mjs"),
        ["vestlang_evaluate", "input.json"],
      );
      expect(exitCode).toBe(0);
      expectKnownSchedule(stdout);
    } finally {
      await rm(elsewhere, { recursive: true, force: true });
    }
  });

  it("is under 2 MB", async () => {
    expect((await stat(ZIP)).size).toBeLessThan(2_000_000);
  });
});
