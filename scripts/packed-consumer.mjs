/** A throwaway project for tests that consume packages the way a site installs them. */
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const [npmCommand, ...npmArguments] =
  process.platform === "win32"
    ? [process.execPath, join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js")]
    : ["npm"];

async function link(consumer, name, source) {
  const path = join(consumer, "node_modules", name);
  await mkdir(dirname(path), { recursive: true });
  await symlink(source, path, process.platform === "win32" ? "junction" : "dir");
}

/**
 * Packs each directory of `packed` into the project's node_modules, links `linked` packages from the
 * directories given, and writes `files`.
 */
export async function packedConsumer({ packed, linked = {}, files = {} }) {
  const root = await mkdtemp(join(tmpdir(), "ternaus-consumer-"));
  const consumer = join(root, "consumer");
  for (const directory of packed) {
    const [{ filename }] = JSON.parse(
      execFileSync(
        npmCommand,
        [
          ...npmArguments,
          "pack",
          "--json",
          "--ignore-scripts",
          "--cache",
          join(root, "cache"),
          "--pack-destination",
          root,
        ],
        { cwd: directory, encoding: "utf8", stdio: "pipe" },
      ),
    );
    const { name } = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
    const destination = join(consumer, "node_modules", name);
    await mkdir(destination, { recursive: true });
    execFileSync("tar", ["-xzf", join(root, filename), "-C", destination, "--strip-components=1"]);
  }
  for (const [name, source] of Object.entries(linked)) {
    await link(consumer, name, source);
  }
  for (const [path, content] of Object.entries({ "package.json": '{ "type": "module" }\n', ...files })) {
    await mkdir(dirname(join(consumer, path)), { recursive: true });
    await writeFile(join(consumer, path), content);
  }
  return { directory: consumer, remove: () => rm(root, { force: true, recursive: true }) };
}
