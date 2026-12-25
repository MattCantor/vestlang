import { RESOURCES } from "@vestlang/mcp-server/src/resources.ts";
import { TOOLS, type ToolDefinition } from "@vestlang/tools";
import { inputJsonSchema } from "../src/input-schema.js";

// Some descriptions send the reader to a resource only the MCP server has. The
// skill ships the same text as a file.
function pointAtFiles(description: string): string {
  return RESOURCES.reduce(
    (text, { uri, file }) => text.replaceAll(uri, `references/${file}`),
    description,
  );
}

const section = (tool: ToolDefinition) => `## ${tool.name}

**${tool.title}**

${pointAtFiles(tool.description)}

Input schema:

\`\`\`json
${JSON.stringify(inputJsonSchema(tool), null, 2)}
\`\`\`
`;

/** The text of references/tools.md. */
export const toolsReference = () => `# Tool reference

## How to call a tool

\`\`\`
node <skill folder>/scripts/vestlang.mjs <tool> [input.json]
\`\`\`

The input is one JSON object matching the tool's schema, read from the file or, without
one, from stdin. An array of such objects runs the tool once for each. The answer is JSON
on stdout. SKILL.md explains the exit codes.

## Contents

${TOOLS.map(({ name, title }) => `- [${name}](#${name}): ${title}`).join("\n")}

${TOOLS.map(section).join("\n")}`;
