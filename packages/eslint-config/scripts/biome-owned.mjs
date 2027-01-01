/**
 * Writes src/biome-owned.json: the ESLint rules the shared configuration switches off, with the Biome
 * rules that replace each one.
 *
 * The mapping comes from `biome migrate eslint` of the installed Biome, and a rule is listed only when
 * @ternaus/biome-config enables every replacement.
 */
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, promisify } from "node:util";

import { enabledRules } from "../../biome-config/scripts/generate.mjs";

const require = createRequire(import.meta.url);
const biome = require.resolve("@biomejs/biome/bin/biome");
const biomeConfig = require.resolve("@ternaus/biome-config/biome");
const target = fileURLToPath(new URL("../src/biome-owned.json", import.meta.url));

/** Biome's restriction rules ban nothing until configured, so a project's ESLint restrictions must keep running. */
const NEEDS_OPTIONS = /\/noRestricted/u;

/** Plugins whose rule names are offered to the migration, by the namespace a configuration uses. */
const PLUGINS = {
  "@typescript-eslint": "typescript-eslint",
  react: "@ternaus/eslint-plugin-react",
  "react-hooks": "eslint-plugin-react-hooks",
  "jsx-a11y": "eslint-plugin-jsx-a11y",
  "@next/next": "@next/eslint-plugin-next",
  "@tanstack/query": "@tanstack/eslint-plugin-query",
  vitest: "@vitest/eslint-plugin",
  playwright: "eslint-plugin-playwright",
  "testing-library": "eslint-plugin-testing-library",
  import: "eslint-plugin-import",
  unicorn: "eslint-plugin-unicorn",
  sonarjs: "eslint-plugin-sonarjs",
};

/**
 * Biome calls these "inspired by" rather than ports. Each was reviewed as reporting the same code, so
 * two reports would be noise. Every other inspired rule stays on in ESLint.
 */
const REVIEWED_INSPIRED = new Set([
  "@typescript-eslint/consistent-type-imports",
  "no-unused-private-class-members",
  "playwright/no-skipped-test",
  "vitest/no-disabled-tests",
  "vitest/no-duplicate-hooks",
  "vitest/no-focused-tests",
]);

async function candidates() {
  const { builtinRules } = await import("eslint/use-at-your-own-risk");
  const names = [...builtinRules.keys()];
  for (const [namespace, specifier] of Object.entries(PLUGINS)) {
    const module = await import(specifier);
    const plugin = module.default ?? module;
    names.push(...Object.keys(plugin.rules ?? plugin.plugin.rules).map((name) => `${namespace}/${name}`));
  }
  return names;
}

/** The Biome rules `biome migrate eslint` turns on for one ESLint rule. */
async function migrate(directory, name) {
  await writeFile(join(directory, "eslint.config.mjs"), `export default [{ rules: { '${name}': 'error' } }];\n`);
  await writeFile(join(directory, "biome.json"), "{}");
  const flags = ["--include-nursery", ...(REVIEWED_INSPIRED.has(name) ? ["--include-inspired"] : []), "--write"];
  await promisify(execFile)(process.execPath, [biome, "migrate", "eslint", ...flags], { cwd: directory });
  const rules = JSON.parse(await readFile(join(directory, "biome.json"), "utf8")).linter?.rules ?? {};
  return Object.entries(rules).flatMap(([group, settings]) =>
    typeof settings === "object" ? Object.keys(settings).map((rule) => `${group}/${rule}`) : [],
  );
}

export async function generate() {
  const root = await mkdtemp(join(tmpdir(), "ternaus-biome-owned-"));
  const owned = new Map();
  try {
    await copyFile(biomeConfig, join(root, "biome.json"));
    const enabled = new Set(await enabledRules(root));
    const queue = await candidates();
    await Promise.all(
      Array.from({ length: availableParallelism() }, async () => {
        const directory = await mkdtemp(join(root, "worker-"));
        for (let name = queue.pop(); name; name = queue.pop()) {
          const replacements = await migrate(directory, name);
          if (replacements.length > 0 && replacements.every((rule) => enabled.has(rule) && !NEEDS_OPTIONS.test(rule))) {
            owned.set(name, replacements.sort());
          }
        }
      }),
    );
  } finally {
    await rm(root, { force: true, recursive: true });
  }
  return Object.fromEntries([...owned].sort(([left], [right]) => left.localeCompare(right, "en")));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const owned = await generate();
  if (process.argv.includes("--check")) {
    if (!isDeepStrictEqual(JSON.parse(await readFile(target, "utf8")), owned)) {
      throw new Error("src/biome-owned.json is stale: run `pnpm --filter @ternaus/eslint-config generate`.");
    }
  } else {
    await writeFile(target, `${JSON.stringify(owned, undefined, 2)}\n`);
  }
}
