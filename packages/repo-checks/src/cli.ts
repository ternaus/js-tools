#!/usr/bin/env node
import process from "node:process";
import { parseArgs } from "node:util";

import { checkBiomeConfig } from "./biome.js";
import { loadConfig, type RepoChecksConfig } from "./config.js";
import type { Finding } from "./finding.js";
import { checkSuppressions } from "./suppressions.js";
import { checkWorkflows } from "./workflows.js";

const CHECKS: Record<string, (root: string, config: RepoChecksConfig) => Finding[]> = {
  suppressions: (root, config) => checkSuppressions(root, config.suppressions),
  biome: (root, config) => checkBiomeConfig(root, config.biome),
  workflows: (root) => checkWorkflows(root),
};

const USAGE = `Usage: repo-checks [${Object.keys(CHECKS).join("|")}]... [--root <dir>] [--config <file>]

Runs the named checks, or all of them. Exits with 1 on findings and 2 on a usage or configuration error.`;

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { root: { type: "string" }, config: { type: "string" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const names = positionals.length > 0 ? positionals : Object.keys(CHECKS);
  const unknown = names.filter((name) => !Object.hasOwn(CHECKS, name));
  if (unknown.length > 0) {
    throw new Error(`unknown check ${unknown.join(", ")}\n${USAGE}`);
  }
  const root = values.root ?? process.cwd();
  const config = loadConfig(root, values.config);
  const findings = names.flatMap((name) => CHECKS[name]?.(root, config) ?? []);
  for (const { file, line, rule, message } of findings) {
    process.stderr.write(`${file}${line ? `:${line}` : ""} ${rule}: ${message}\n`);
  }
  process.stdout.write(`repo-checks: ${findings.length} finding(s) from ${names.join(", ")}\n`);
  return findings.length > 0 ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  process.stderr.write(`repo-checks: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
