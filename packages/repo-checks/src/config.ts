import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { type ParseError, parse, printParseErrorCode } from "jsonc-parser";

export interface SuppressionOptions {
  /** Regular expression every reason must contain in addition to its text, such as `Q-LINT-\d{3}`. */
  idPattern?: string;
  /** Globs of files that must not contain any suppression. */
  forbid?: string[];
  /** Globs of files that are not scanned, such as generated code. */
  ignore?: string[];
}

export interface BiomeException {
  /** `group/rule`, `group/preset`, `domains/name`, `preset`, or `linter`. */
  rules: string[];
  reason: string;
  /** Limits the exception to overrides whose `includes` are all listed here. Omit for the top-level config. */
  includes?: string[];
}

export interface BiomeRequirement {
  /** Selects the override with exactly these `includes`. Omit for the top-level config. */
  includes?: string[];
  preset?: "all";
  /** Domains that the selected block must set to `all`. */
  domains?: string[];
}

export interface BiomeOptions {
  exceptions?: BiomeException[];
  require?: BiomeRequirement[];
}

export interface RepoChecksConfig {
  suppressions?: SuppressionOptions;
  biome?: BiomeOptions;
}

export const CONFIG_FILE = "repo-checks.json";

const KEYS: Record<string, readonly string[]> = {
  "": ["$schema", "suppressions", "biome"],
  suppressions: ["idPattern", "forbid", "ignore"],
  biome: ["exceptions", "require"],
  "biome.exceptions": ["rules", "reason", "includes"],
  "biome.require": ["includes", "preset", "domains"],
};

export function parseJsonc(file: string): unknown {
  const errors: ParseError[] = [];
  const value: unknown = parse(readFileSync(file, "utf8"), errors, { allowTrailingComma: true });
  const [error] = errors;
  if (error) {
    throw new Error(`${file}: invalid JSON: ${printParseErrorCode(error.error)} at offset ${error.offset}`);
  }
  return value;
}

// A misspelled option would otherwise silently relax a check.
function rejectUnknownKeys(value: unknown, section: string, file: string): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      rejectUnknownKeys(item, section, file);
    }
    return;
  }
  const allowed = KEYS[section];
  if (!(allowed && value && typeof value === "object")) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (!allowed.includes(key)) {
      throw new Error(`${file}: unknown option ${section ? `${section}.` : ""}${key}`);
    }
    rejectUnknownKeys(child, section ? `${section}.${key}` : key, file);
  }
}

/** Reads `file`, or `repo-checks.json` in `root` when it exists. */
export function loadConfig(root: string, file?: string): RepoChecksConfig {
  const configPath = file ? path.resolve(file) : path.join(root, CONFIG_FILE);
  if (!(file || existsSync(configPath))) {
    return {};
  }
  const config = parseJsonc(configPath);
  rejectUnknownKeys(config, "", configPath);
  return config as RepoChecksConfig;
}
