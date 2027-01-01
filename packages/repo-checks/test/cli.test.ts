import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";

import { removeRepositories, repository } from "./helpers.js";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const cli = path.join(packageRoot, "dist", "cli.js");
const run = (args: string[], env?: Record<string, string>) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", env: { ...process.env, ...env } });

afterAll(removeRepositories);

describe("repo-checks CLI", () => {
  const files = {
    "biome.json": '{ "linter": { "rules": { "preset": "all" } } }',
    "a.ts": "// eslint-disable\n",
  };

  test("runs the named checks and sets the exit code", () => {
    const root = repository(files);
    expect(run(["--root", root, "biome", "workflows"]).status).toBe(0);
    const failed = run(["--root", root]);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("a.ts:1 missing-reason");
  });

  test("reads repo-checks.json and rejects a misspelled option", () => {
    const ignored = repository({ ...files, "repo-checks.json": '{ "suppressions": { "ignore": ["a.ts"] } }' });
    expect(run(["--root", ignored]).status).toBe(0);
    const misspelled = repository({ ...files, "repo-checks.json": '{ "suppressions": { "forbidden": [] } }' });
    const result = run(["--root", misspelled]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("unknown option suppressions.forbidden");
  });

  test.each([
    ['{ "suppressions": [{ "forbid": ["**"] }] }', "suppressions must be an object"],
    ['{ "suppressions": { "forbid": "**" } }', "suppressions.forbid must be an array"],
    ['{ "biome": { "exceptions": [{ "reason": "why" }] } }', "every biome.exceptions entry needs rules"],
  ])("rejects the misshapen configuration %s", (source, message) => {
    const result = run(["--root", repository({ ...files, "repo-checks.json": source })]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(message);
  });

  test("says that a Git repository is required outside one", () => {
    const root = repository(files);
    rmSync(path.join(root, ".git"), { recursive: true });
    // The temporary directory may itself be inside a repository, and Git translates its messages.
    const result = run(["--root", root], { GIT_CEILING_DIRECTORIES: path.dirname(root), LC_ALL: "C" });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("must be a Git repository: fatal: not a git repository");
    expect(result.stderr).not.toContain("Command failed");
  });

  test("rejects an unknown check", () => {
    expect(run(["lint"]).status).toBe(2);
  });
});
