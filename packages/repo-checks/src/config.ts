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
  /** Entries the config's `extends` must name. Applies to a config file, not to an override. */
  extends?: string[];
  preset?: "all";
  /** Domains that must be `all` in the selected block, its own or inherited from `extends`. */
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

type Shape = "string" | readonly [Shape] | { readonly [key: string]: Shape };

const STRINGS = ["string"] as const;
const SHAPE: Shape = {
  $schema: "string",
  suppressions: { idPattern: "string", forbid: STRINGS, ignore: STRINGS },
  biome: {
    exceptions: [{ rules: STRINGS, reason: "string", includes: STRINGS }],
    require: [{ includes: STRINGS, extends: STRINGS, preset: "string", domains: STRINGS }],
  },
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

// A misspelled or misplaced option would otherwise silently relax a check.
function validate(value: unknown, shape: Shape, name: string, file: string): void {
  const fail = (expected: string): never => {
    throw new Error(`${file}: ${name || "the configuration"} must be ${expected}`);
  };
  if (shape === "string") {
    if (typeof value !== "string") {
      fail("a string");
    }
  } else if (Array.isArray(shape)) {
    for (const item of Array.isArray(value) ? value : fail("an array")) {
      validate(item, shape[0], name, file);
    }
  } else {
    const entries = value && typeof value === "object" && !Array.isArray(value) ? value : fail("an object");
    for (const [key, child] of Object.entries(entries)) {
      const option = name ? `${name}.${key}` : key;
      const expected = (shape as Record<string, Shape>)[key];
      if (!(Object.hasOwn(shape, key) && expected)) {
        throw new Error(`${file}: unknown option ${option}`);
      }
      validate(child, expected, option, file);
    }
  }
}

/** Reads `file`, or `repo-checks.json` in `root` when it exists. */
export function loadConfig(root: string, file?: string): RepoChecksConfig {
  const configPath = file ? path.resolve(file) : path.join(root, CONFIG_FILE);
  if (!(file || existsSync(configPath))) {
    return {};
  }
  const config = parseJsonc(configPath);
  validate(config, SHAPE, "", configPath);
  const { biome } = config as RepoChecksConfig;
  if (biome?.exceptions?.some((exception) => !exception.rules)) {
    throw new Error(`${configPath}: every biome.exceptions entry needs rules`);
  }
  return config as RepoChecksConfig;
}
