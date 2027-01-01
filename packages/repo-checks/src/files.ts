import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

// Committed package-manager releases and dependencies are not the project's code.
const VENDORED = ["node_modules", ".yarn"];

function git(root: string, args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: "pipe" });
  } catch (error) {
    // Git's own reason is on stderr; it is absent when git cannot be started.
    const { stderr, message } = error as Error & { stderr?: string };
    throw new Error(`cannot list the files of ${root}, which must be a Git repository: ${stderr?.trim() || message}`, {
      cause: error,
    });
  }
}

/** Tracked and untracked-but-not-ignored files, as forward-slash paths relative to `root`. */
export function repositoryFiles(root: string): string[] {
  return git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    .split("\0")
    .filter(
      (file) => file && !file.split("/").some((part) => VENDORED.includes(part)) && existsSync(path.join(root, file)),
    )
    .sort();
}

export function matchesAny(file: string, globs: readonly string[]): boolean {
  return globs.some((glob) => path.posix.matchesGlob(file, glob));
}
