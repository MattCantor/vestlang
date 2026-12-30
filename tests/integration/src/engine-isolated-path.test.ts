// The check that builds the engine outside the repo is only as good as the PATH
// it hands its commands: if the repo's own tools stay on it, an engine package
// that forgot to declare one still passes. These pin which entries survive.
import { describe, expect, it } from "vitest";
import { delimiter } from "node:path";
import { pathOutsideRepo } from "../../../scripts/check-engine-isolated.mjs";

const REPO = "/work/repo";

function clean(...entries: string[]): string[] {
  const cleaned = pathOutsideRepo(entries.join(delimiter), REPO);
  return cleaned === "" ? [] : cleaned.split(delimiter);
}

describe("PATH for the isolated engine check", () => {
  it("drops the repo root and everything under it", () => {
    expect(
      clean(
        "/work/repo/node_modules/.bin",
        "/work/repo",
        "/work/repo/",
        "/work/repo/packages/core/node_modules/.bin",
      ),
    ).toEqual([]);
  });

  it("keeps entries outside the repo, in order", () => {
    const outside = ["/opt/node/bin", "/usr/local/bin", "/usr/bin"];
    expect(
      clean(outside[0], "/work/repo/node_modules/.bin", outside[1], outside[2]),
    ).toEqual(outside);
  });

  it("keeps the repo's parent and siblings whose names start the same way", () => {
    const outside = ["/work", "/work/repo-tools/bin", "/work/repository/bin"];
    expect(clean(...outside)).toEqual(outside);
  });

  it("sees through .. segments that lead into or out of the repo", () => {
    expect(clean("/usr/../work/repo/bin", "/work/repo/../bin")).toEqual([
      "/work/repo/../bin",
    ]);
  });

  it("drops relative entries, including the empty one for the current directory", () => {
    expect(
      clean("node_modules/.bin", "", ".", "../bin", "/usr/bin", ""),
    ).toEqual(["/usr/bin"]);
  });
});
