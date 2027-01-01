import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

// Committed package-manager releases and dependencies are not the project's code.
const VENDORED = ["node_modules", ".yarn"];

/** Tracked and untracked-but-not-ignored files, as forward-slash paths relative to `root`. */
export function repositoryFiles(root: string): string[] {
  const output = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return output
    .split("\0")
    .filter(
      (file) => file && !file.split("/").some((part) => VENDORED.includes(part)) && existsSync(path.join(root, file)),
    )
    .sort();
}

export function matchesAny(file: string, globs: readonly string[]): boolean {
  return globs.some((glob) => path.posix.matchesGlob(file, glob));
}
