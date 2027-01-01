import { readFileSync } from "node:fs";
import { join } from "node:path";

const JSONC_NOISE = /(?<string>"(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=\s*[\]}])/gu;
const GROUP_PREFIX = /\/.*/u;

/** Removes comments and trailing commas from JSONC, leaving string contents alone. */
const stripJsonc = (text) => text.replaceAll(JSONC_NOISE, (...args) => args.at(-1).string ?? "");

function readBiomeConfig(directory) {
  for (const name of ["biome.json", "biome.jsonc"]) {
    try {
      return JSON.parse(stripJsonc(readFileSync(join(directory, name), "utf8")));
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw new Error(`Cannot read ${join(directory, name)}: ${error.message}`, { cause: error });
      }
    }
  }
  return {};
}

const isOff = (setting) => setting === "off" || setting?.level === "off";

/**
 * The Biome rules the project's own `biome.json` or `biome.jsonc` switches off, as `group/rule`.
 * Returns `"all"` when the linter is disabled.
 */
export function biomeRulesOff(directory = process.cwd()) {
  const linter = readBiomeConfig(directory).linter;
  if (linter?.enabled === false) {
    return "all";
  }
  const off = new Set();
  for (const [group, rules] of Object.entries(linter?.rules ?? {})) {
    if (isOff(rules)) {
      off.add(`${group}/`);
    } else if (typeof rules === "object") {
      for (const [rule, setting] of Object.entries(rules)) {
        if (isOff(setting)) {
          off.add(`${group}/${rule}`);
        }
      }
    }
  }
  return off;
}

/** Whether Biome, as the project configures it, still runs every replacement of an ESLint rule. */
export function isBiomeOwned(replacements, off) {
  return off !== "all" && !replacements.some((rule) => off.has(rule) || off.has(rule.replace(GROUP_PREFIX, "/")));
}
