import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const STRING = String.raw`(?<string>"(?:[^"\\]|\\.)*")`;
const COMMENTS = new RegExp(String.raw`${STRING}|\/\/[^\n]*|\/\*[\s\S]*?\*\/`, "gu");
const TRAILING_COMMAS = new RegExp(String.raw`${STRING}|,(?=\s*[\]}])`, "gu");
const GROUP_PREFIX = /\/.*/u;

const keepString = (...args) => args.at(-1).string ?? "";

/** Removes comments, then trailing commas, from JSONC, leaving string contents alone. */
const stripJsonc = (text) => text.replaceAll(COMMENTS, keepString).replaceAll(TRAILING_COMMAS, keepString);

const CONFIG_NAMES = ["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"];

/** The config Biome would use: the first of its file names in the directory or the nearest parent with one. */
function readBiomeConfig(directory) {
  for (let current = directory, parent; parent !== current; current = parent) {
    parent = dirname(current);
    for (const name of CONFIG_NAMES) {
      try {
        return JSON.parse(stripJsonc(readFileSync(join(current, name), "utf8")));
      } catch (error) {
        if (error.code !== "ENOENT") {
          throw new Error(`Cannot read ${join(current, name)}: ${error.message}`, { cause: error });
        }
      }
    }
  }
  return {};
}

const isOff = (setting) => setting === "off" || setting?.level === "off";
const isObject = (value) => typeof value === "object" && value !== null;

/** A `preset` of `none`, or the deprecated `recommended: false` with no preset, turns the unlisted rules off. */
const presetsOff = (rules) => rules.preset === "none" || (rules.preset === undefined && rules.recommended === false);

/** Whether a group is enabled as a whole, which wins over a global preset of `none`. */
const groupOn = (rules) => (isObject(rules) ? rules.preset === "all" || rules.preset === "recommended" : !isOff(rules));

/** Records what one group of rules switches off, and, at the top level, which rules and groups it enables. */
function collectGroup(group, rules, state, top) {
  if (rules === null) {
    return;
  }
  if (isOff(rules) || (isObject(rules) && presetsOff(rules))) {
    state.off.add(`${group}/`);
  } else if (top && groupOn(rules)) {
    state.onGroups.add(`${group}/`);
  }
  for (const [rule, setting] of Object.entries(isObject(rules) ? rules : {})) {
    if (isOff(setting)) {
      state.off.add(`${group}/${rule}`);
    } else if (top && rule !== "preset" && rule !== "recommended") {
      state.on.add(`${group}/${rule}`);
    }
  }
}

const lintingDisabled = (block) => block?.linter?.enabled === false || block?.javascript?.linter?.enabled === false;

/** Records what one block of configuration (the top level or an override) switches off. */
function collect(block, state, top) {
  state.all ||= lintingDisabled(block);
  const { preset, recommended, ...groups } = block?.linter?.rules ?? {};
  if (presetsOff({ preset, recommended })) {
    state.off.add("*");
  }
  for (const [group, rules] of Object.entries(groups)) {
    collectGroup(group, rules, state, top);
  }
}

/**
 * What the project's Biome configuration switches off, including its `overrides`, which apply to only some
 * files but still leave those files unchecked.
 *
 * `off` holds `group/rule`, `group/` (a group turned off or without rules) and `*` (no rules by default);
 * `on` and `onGroups` hold the rules and groups the top level enables explicitly; `all` is set when linting
 * is disabled anywhere.
 */
export function biomeRulesOff(directory = process.cwd()) {
  const config = readBiomeConfig(directory);
  const state = { all: false, off: new Set(), on: new Set(), onGroups: new Set() };
  collect(config, state, true);
  for (const override of config.overrides ?? []) {
    collect(override, state, false);
  }
  return state;
}

/** Whether Biome, as the project configures it, still runs every replacement of an ESLint rule. */
export function isBiomeOwned(replacements, { all, off, on, onGroups }) {
  const isOffHere = (rule) => {
    const group = rule.replace(GROUP_PREFIX, "/");
    const groupOff = off.has(group) || (off.has("*") && !onGroups.has(group));
    return off.has(rule) || (groupOff && !on.has(rule));
  };
  return !(all || replacements.some(isOffHere));
}
