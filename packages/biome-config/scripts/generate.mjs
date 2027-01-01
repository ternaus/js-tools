/**
 * Writes shared.json from exceptions.mjs and the installed Biome.
 *
 * `preset: all` keeps each rule's default severity: `info` diagnostics never fail `biome lint`, and
 * warnings fail it only with `--error-on-warnings`. Every enabled rule below `error` is raised to it.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, promisify } from "node:util";

import { EXCEPTIONS, OPTIONS } from "../exceptions.mjs";

const require = createRequire(import.meta.url);
const DEFAULT_SEVERITY = /Default severity: (?<severity>\w+)/u;
const ENABLED_RULE = /^ +[a-z0-9]+\/\w+(?=\r?$)/gmu;
const biome = require.resolve("@biomejs/biome/bin/biome");
const { version } = require("@biomejs/biome/package.json");
const target = fileURLToPath(new URL("../shared.json", import.meta.url));

async function run(arguments_, cwd) {
  const { stdout } = await promisify(execFile)(process.execPath, [biome, ...arguments_], { cwd });
  return stdout;
}

/** The rules Biome reports as enabled for a directory's configuration, as `group/name`. */
export async function enabledRules(cwd) {
  const report = await run(["rage", "--linter"], cwd);
  const section = report.slice(report.indexOf("Enabled rules:"));
  return section.match(ENABLED_RULE).map((line) => line.trim());
}

async function defaultSeverities(rules) {
  const severities = new Map();
  const queue = [...rules];
  await Promise.all(
    Array.from({ length: availableParallelism() }, async () => {
      for (let rule = queue.pop(); rule; rule = queue.pop()) {
        const explanation = await run(["explain", rule.split("/")[1]]);
        severities.set(rule, DEFAULT_SEVERITY.exec(explanation).groups.severity);
      }
    }),
  );
  return severities;
}

function configuration(levels) {
  const rules = {};
  for (const [rule, level] of [...levels].sort(([left], [right]) => left.localeCompare(right))) {
    const [group, name] = rule.split("/");
    rules[group] ??= {};
    rules[group][name] = level;
  }
  return {
    $schema: `https://biomejs.dev/schemas/${version}/schema.json`,
    formatter: { indentStyle: "space", indentWidth: 2, lineWidth: 120 },
    css: { parser: { tailwindDirectives: true } },
    // Biome detects test globals from the nearest package.json, which in a workspace often declares no test runner.
    linter: { domains: { test: "all" }, rules: { preset: "all", ...rules } },
    // Playwright has no `it`; elsewhere Biome's default stands.
    overrides: [
      // `node:test` passes a context to its callbacks, which the rule takes for a `done` callback.
      { includes: ["**/*.test.mjs"], linter: { rules: { style: { noDoneCallback: "off" } } } },
      {
        includes: ["**/e2e/**"],
        linter: {
          rules: {
            style: {
              useConsistentTestIt: { level: "error", options: { function: "test", withinDescribe: "test" } },
            },
          },
        },
      },
    ],
  };
}

export async function generate() {
  const levels = new Map(EXCEPTIONS.flatMap(({ rules }) => rules.map((rule) => [rule, "off"])));
  const directory = await mkdtemp(join(tmpdir(), "ternaus-biome-config-"));
  try {
    await writeFile(join(directory, "biome.json"), JSON.stringify(configuration(levels)));
    for (const [rule, severity] of await defaultSeverities(await enabledRules(directory))) {
      if (severity !== "error") {
        levels.set(rule, "error");
      }
    }
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
  for (const [rule, options] of Object.entries(OPTIONS)) {
    levels.set(rule, { level: "error", options });
  }
  return configuration(levels);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = await generate();
  if (process.argv.includes("--check")) {
    if (!isDeepStrictEqual(JSON.parse(await readFile(target, "utf8")), config)) {
      throw new Error("shared.json is stale: run `pnpm --filter @ternaus/biome-config generate`.");
    }
  } else {
    await writeFile(target, `${JSON.stringify(config, undefined, 2)}\n`);
  }
}
