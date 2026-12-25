// A release can't be rehearsed, so these check how the workflows are wired: that
// the skill zip is handed from the job that builds it to the job that releases it,
// that only a run which published the server creates a release, and that neither
// job holds more access than it needs.
import { describe, expect, it } from "vitest";
import { jobBlock, jobKey, stepBlock } from "./workflow-text.js";

const ZIP = "path: apps/skill/dist/vestlang.zip";

// The artifact's own name, indented under `with:`, not the step's.
const ARTIFACT_NAME = /^ {10}name: vestlang-skill$/m;

// A condition on the step itself. Left out, a step runs only if every step before
// it succeeded.
const STEP_CONDITION = /^ {8}if:/m;

describe("release.yml: the job that publishes to npm", () => {
  const job = jobBlock("release.yml", "release");
  const publishServer = stepBlock(
    job,
    "Publish @vestlang/mcp-server (Trusted Publishing, OIDC)",
  );

  it("can read the repo and prove its identity to npm, nothing more", () => {
    expect(jobKey(job, "permissions").split("\n").slice(1)).toEqual([
      "      contents: read",
      "      id-token: write",
    ]);
  });

  it("hands over the server's version and whether it was published", () => {
    expect(jobKey(job, "outputs").split("\n").slice(1)).toEqual([
      "      mcp_version: ${{ steps.mcp-version.outputs.mcp_version }}",
      "      mcp_published: ${{ steps.publish-mcp-server.outputs.mcp_published }}",
    ]);

    const readVersion = stepBlock(job, "Read the @vestlang/mcp-server version");
    expect(readVersion).toContain("id: mcp-version");
    expect(readVersion).toContain("./apps/mcp-server/package.json");
    expect(readVersion).toContain(
      'echo "mcp_version=$VERSION" >> "$GITHUB_OUTPUT"',
    );
  });

  it("says it published only right after pnpm publish succeeds", () => {
    expect(publishServer).toContain("id: publish-mcp-server");
    expect(publishServer).toMatch(
      /\n +else\n +pnpm publish --access public\n +echo "mcp_published=true" >> "\$GITHUB_OUTPUT"\n +fi$/,
    );
    expect(job.match(/mcp_published=/g)).toHaveLength(1);
  });

  it("stops at a failed pnpm publish", () => {
    // GitHub's default shell exits at the first failing command. Another shell, or
    // `set +e`, could carry on and report a publish that never happened.
    expect(job).not.toContain("shell:");
    expect(publishServer).not.toContain("set +e");
    expect(publishServer).not.toMatch(STEP_CONDITION);
  });

  it("saves the zip after the tests and before anything is published", () => {
    const upload = stepBlock(job, "Upload the skill zip");
    expect(upload).toContain("uses: actions/upload-artifact@v4");
    expect(upload).toMatch(ARTIFACT_NAME);
    expect(upload).toContain(ZIP);
    expect(upload).toContain("if-no-files-found: error");

    const at = job.indexOf(upload);
    expect(at).toBeGreaterThan(job.indexOf("run: pnpm test"));
    expect(at).toBeLessThan(job.indexOf("- name: Publish "));
    expect(at).toBeLessThan(job.indexOf("pnpm publish"));
  });
});

describe("release.yml: the job that releases the skill", () => {
  const job = jobBlock("release.yml", "skill-release");
  const create = stepBlock(job, "Create the GitHub release");

  it("runs only after a run that published the server", () => {
    expect(job).toMatch(/^ {4}needs: release$/m);
    expect(job).toMatch(
      /^ {4}if: \$\{\{ needs\.release\.outputs\.mcp_published == 'true' \}\}$/m,
    );
  });

  it("can write to the repo, nothing more", () => {
    expect(jobKey(job, "permissions").split("\n").slice(1)).toEqual([
      "      contents: write",
    ]);
  });

  it("downloads the zip the first job saved, into the working directory", () => {
    const download = stepBlock(job, "Download the skill zip");
    expect(download).toContain("uses: actions/download-artifact@v4");
    expect(download).toMatch(ARTIFACT_NAME);
    // The next step looks for vestlang.zip where it runs.
    expect(download).not.toContain("path:");
  });

  it("creates the release at this commit, with the version in the tag and file name", () => {
    expect(create).toContain("GH_TOKEN: ${{ github.token }}");
    expect(create).toContain(
      "VERSION: ${{ needs.release.outputs.mcp_version }}",
    );
    const copy = 'cp vestlang.zip "vestlang-skill-$VERSION.zip"';
    expect(create).toContain(copy);
    expect(create.indexOf(copy)).toBeLessThan(
      create.indexOf("gh release create"),
    );
    // The space after the file name rules out a `#label` suffix, which changes
    // only how the asset is displayed.
    expect(create).toContain(
      'gh release create "skill-v$VERSION" "vestlang-skill-$VERSION.zip" ',
    );
    expect(create).toContain('--target "$GITHUB_SHA"');
    expect(create).toContain('--repo "$GITHUB_REPOSITORY"');
    expect(create).toContain('--title "vestlang skill $VERSION"');
  });

  it("always publishes a full release, visible to everyone", () => {
    expect(create).not.toMatch(/--(draft|prerelease)\b/);
    expect(create).not.toMatch(STEP_CONDITION);
  });

  it("gives the version and the commit in the release notes", () => {
    expect(create).toContain('--notes "$NOTES"');
    const notes = /^ {10}NOTES: \|\n((?: {12}.*\n|\n)+)/m.exec(create)?.[1];
    expect(notes).toContain("${{ needs.release.outputs.mcp_version }}");
    expect(notes).toContain("${{ github.sha }}");
  });
});

describe("ci.yml: the skill zip on a pull request", () => {
  const job = jobBlock("ci.yml", "check");
  const upload = stepBlock(job, "Upload the skill zip");

  it("is attached to the run after the build", () => {
    expect(upload).toContain("uses: actions/upload-artifact@v4");
    expect(upload).toContain(ZIP);
    expect(upload).toContain("if-no-files-found: error");
    expect(job.indexOf(upload)).toBeGreaterThan(job.indexOf("run: pnpm build"));
  });

  it("is attached on pull requests only", () => {
    expect(upload).toContain("if: ${{ github.event_name == 'pull_request' }}");
  });
});
