import { readFileSync } from "node:fs";
import { join } from "node:path";

const STRING = String.raw`(?<string>"(?:[^"\\]|\\.)*")`;
const COMMENTS = new RegExp(String.raw`${STRING}|\/\/[^\n]*|\/\*[\s\S]*?\*\/`, "gu");
const TRAILING_COMMAS = new RegExp(String.raw`${STRING}|,(?=\s*[\]}])`, "gu");
const GROUP_PREFIX = /\/.*/u;

const keepString = (...args) => args.at(-1).string ?? "";

/** Removes comments, then trailing commas, from JSONC, leaving string contents alone. */
const stripJsonc = (text) => text.replaceAll(COMMENTS, keepString).replaceAll(TRAILING_COMMAS, keepString);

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

/** Records what one group of rules switches off, and, at the top level, which rules it enables. */
function collectGroup(group, rules, state, top) {
  if (isOff(rules) || rules?.preset === "none") {
    state.off.add(`${group}/`);
  }
  for (const [rule, setting] of Object.entries(typeof rules === "object" ? rules : {})) {
    if (isOff(setting)) {
      state.off.add(`${group}/${rule}`);
    } else if (top && rule !== "preset") {
      state.on.add(`${group}/${rule}`);
    }
  }
}

/** Records what one `linter` block (the top level or an override) switches off, as `group/rule`, `group/` or `*`. */
function collect(linter, state, top) {
  state.all ||= linter?.enabled === false;
  const { preset, ...groups } = linter?.rules ?? {};
  if (preset === "none") {
    state.off.add("*");
  }
  for (const [group, rules] of Object.entries(groups)) {
    collectGroup(group, rules, state, top);
  }
}

/**
 * What the project's own `biome.json` or `biome.jsonc` switches off, including its `overrides`, which
 * apply to only some files but still leave those files unchecked.
 *
 * `off` holds `group/rule`, `group/` (a group turned off or with preset `none`) and `*` (preset `none`);
 * `on` holds the rules the top level enables explicitly; `all` is set when the linter is disabled anywhere.
 */
export function biomeRulesOff(directory = process.cwd()) {
  const config = readBiomeConfig(directory);
  const state = { all: false, off: new Set(), on: new Set() };
  collect(config.linter, state, true);
  for (const override of config.overrides ?? []) {
    collect(override.linter, state, false);
  }
  return state;
}

/** Whether Biome, as the project configures it, still runs every replacement of an ESLint rule. */
export function isBiomeOwned(replacements, { all, off, on }) {
  const isOffHere = (rule) => {
    const groupOff = off.has("*") || off.has(rule.replace(GROUP_PREFIX, "/"));
    return off.has(rule) || (groupOff && !on.has(rule));
  };
  return !(all || replacements.some(isOffHere));
}
