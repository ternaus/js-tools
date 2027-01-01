import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import type { BiomeException, BiomeOptions, BiomeRequirement } from "./config.js";
import { parseJsonc } from "./config.js";
import { repositoryFiles } from "./files.js";
import type { Finding } from "./finding.js";

type Setting = string | { level?: string } | undefined;
type Group = string | ({ preset?: string; recommended?: boolean } & Record<string, unknown>);

interface Linter {
  enabled?: boolean;
  domains?: Record<string, string>;
  rules?: { preset?: string; recommended?: boolean } & Record<string, unknown>;
}

interface BiomeConfig {
  root?: boolean;
  extends?: string | string[];
  linter?: Linter;
  overrides?: { includes?: string[]; linter?: Linter }[];
}

/** One `linter` block of a config file. `includes` is absent for the repository-wide block. */
interface Block {
  file: string;
  includes: string[] | undefined;
  /** The preset of an override; the preset of a config as a whole is judged after its `extends`. */
  override?: boolean;
  /** From a shared package: it counts towards the effective settings but needs no exceptions. */
  trusted?: boolean;
  linter: Linter;
}

const CONFIG_NAME = /(?:^|\/)biome\.jsonc?$/u;
const ROOT_CONFIGS = ["biome.json", "biome.jsonc"];
// `info` diagnostics never fail a run, so the rule is effectively off.
const SILENT_LEVELS = ["off", "info"];

function presetOf(rules: { preset?: string; recommended?: boolean } | undefined): string | undefined {
  if (rules?.preset) {
    return rules.preset;
  }
  return rules?.recommended === false ? "none" : undefined;
}

function groupWeakenings(group: string, rules: Group): string[] {
  if (typeof rules === "string") {
    return SILENT_LEVELS.includes(rules) ? [group] : [];
  }
  return Object.entries(rules).flatMap(([rule, value]) => {
    if (rule === "preset" || rule === "recommended") {
      return value === "all" || value === true ? [] : [`${group}/preset`];
    }
    const setting = value as Setting;
    const level = typeof setting === "object" ? setting.level : setting;
    return level && SILENT_LEVELS.includes(level) ? [`${group}/${rule}`] : [];
  });
}

/** Everything one block switches off relative to the `all` preset, except the preset itself. */
function weakenings({ enabled, domains = {}, rules = {} }: Linter): string[] {
  return [
    ...(enabled === false ? ["linter"] : []),
    ...Object.entries(domains)
      .filter(([, value]) => value !== "all")
      .map(([domain]) => `domains/${domain}`),
    ...Object.entries(rules)
      .filter(([group]) => group !== "preset" && group !== "recommended")
      .flatMap(([group, value]) => groupWeakenings(group, value as Group)),
  ];
}

/** Resolves an `extends` entry. `local` marks a file of this repository rather than a shared package. */
function resolveExtends(configPath: string, entry: string): { target: string; local: boolean } | undefined {
  const relative = path.resolve(path.dirname(configPath), entry);
  if (existsSync(relative)) {
    return { target: relative, local: true };
  }
  try {
    return { target: createRequire(configPath).resolve(entry), local: false };
  } catch {
    return;
  }
}

interface Loaded {
  preset: string | undefined;
  /** What the config itself names in `extends`. */
  extends: string[];
  /** Directory glob of a nested config; absent for the root. */
  includes: string[] | undefined;
  blocks: Block[];
  findings: Finding[];
}

/**
 * Reads a config and the configs it extends, in the order Biome applies them. Blocks of local files are
 * checked like the file itself; those of a shared package are the reviewed baseline.
 */
function load(root: string, configPath: string, scope: string, seen = new Set<string>()): Loaded {
  const file = path.relative(root, configPath).split(path.sep).join("/");
  const includes = scope ? [`${scope}**`] : undefined;
  const loaded: Loaded = { preset: undefined, extends: [], includes, blocks: [], findings: [] };
  if (seen.has(configPath)) {
    return loaded;
  }
  seen.add(configPath);
  const config = parseJsonc(configPath) as BiomeConfig;
  const inherited = typeof config.extends === "string" ? [config.extends] : (config.extends ?? []);
  loaded.extends = inherited;
  for (const entry of inherited.filter((item) => item !== "//")) {
    const resolved = resolveExtends(configPath, entry);
    if (!resolved) {
      loaded.findings.push({ file, rule: "unresolved-extends", message: `cannot resolve extended config ${entry}` });
      continue;
    }
    const base = load(root, resolved.target, scope, seen);
    loaded.preset = base.preset ?? loaded.preset;
    loaded.findings.push(...base.findings);
    loaded.blocks.push(...(resolved.local ? base.blocks : base.blocks.map((block) => ({ ...block, trusted: true }))));
  }
  loaded.preset = presetOf(config.linter?.rules) ?? loaded.preset;
  const scoped = (includes: string[]) => includes.map((glob) => `${scope}${glob}`);
  if (config.linter) {
    loaded.blocks.push({ file, includes, linter: config.linter });
  }
  for (const override of config.overrides ?? []) {
    if (override.linter) {
      loaded.blocks.push({ file, includes: scoped(override.includes ?? []), override: true, linter: override.linter });
    }
  }
  return loaded;
}

function covers(exception: BiomeException, includes: string[] | undefined): boolean {
  if (!exception.includes) {
    return true;
  }
  return includes?.every((glob) => exception.includes?.includes(glob)) ?? false;
}

function requirementFindings(
  requirement: BiomeRequirement,
  blocks: Block[],
  extended: ReadonlyMap<string, string[]>,
  file: string,
): Finding[] {
  const wanted = JSON.stringify(requirement.includes);
  // Later blocks with the same includes override earlier ones, as in Biome.
  let preset: string | undefined;
  let domains: Record<string, string> = {};
  for (const { includes, linter } of blocks) {
    if (JSON.stringify(includes) === wanted) {
      preset = presetOf(linter.rules) ?? preset;
      domains = { ...domains, ...linter.domains };
    }
  }
  const scope = requirement.includes?.join(", ") ?? "the top-level config";
  const entries = extended.get(wanted ?? "") ?? [];
  const missing = [
    ...(requirement.extends ?? []).filter((entry) => !entries.includes(entry)).map((entry) => `extends "${entry}"`),
    ...(requirement.preset && preset !== requirement.preset ? [`preset "${requirement.preset}"`] : []),
    ...(requirement.domains ?? [])
      .filter((domain) => domains[domain] !== "all")
      .map((domain) => `domain ${domain} set to "all"`),
  ];
  return missing.map((item) => ({ file, rule: "missing-requirement", message: `${scope} must have ${item}` }));
}

/** Reports Biome settings weaker than the `all` preset that have no declared exception, and stale exceptions. */
export function checkBiomeConfig(root: string, { exceptions = [], require = [] }: BiomeOptions = {}): Finding[] {
  // `createRequire` rejects relative paths.
  const directory = path.resolve(root);
  const configs = repositoryFiles(directory).filter((file) => CONFIG_NAME.test(file));
  const rootConfig = ROOT_CONFIGS.find((name) => configs.includes(name));
  if (!rootConfig) {
    return [{ file: "biome.json", rule: "missing-config", message: "no Biome config in the repository root" }];
  }
  const main = load(directory, path.join(directory, rootConfig), "");
  const loaded = [main];
  const weakened: (Pick<Block, "file" | "includes"> & { rule: string })[] = [];
  if (main.preset !== "all") {
    weakened.push({ file: rootConfig, includes: undefined, rule: "preset" });
  }
  // Biome treats a nested file as a project config only when it declares that it is not a root.
  for (const file of configs.filter((candidate) => candidate.includes("/"))) {
    const config = parseJsonc(path.join(directory, file)) as BiomeConfig;
    if (config.root === false || config.extends === "//") {
      const scope = `${path.posix.dirname(file)}/`;
      const nested = load(directory, path.join(directory, file), scope);
      loaded.push(nested);
      // Without a preset of its own, a nested config keeps the root's.
      if (nested.preset && nested.preset !== "all") {
        weakened.push({ file, includes: [`${scope}**`], rule: "preset" });
      }
    }
  }
  const blocks = loaded.flatMap((item) => item.blocks);
  // Keyed like requirements: by the includes a config's own top-level block covers.
  const extended = new Map(loaded.map((item) => [JSON.stringify(item.includes) ?? "", item.extends]));
  for (const { file, includes, override, linter } of blocks.filter((block) => !block.trusted)) {
    const preset = override ? presetOf(linter.rules) : undefined;
    const rules = [...(preset && preset !== "all" ? ["preset"] : []), ...weakenings(linter)];
    weakened.push(...rules.map((rule) => ({ file, includes, rule })));
  }

  const used = new Set<string>();
  const findings = loaded.flatMap((item) => item.findings);
  for (const { file, includes, rule } of weakened) {
    const declared = [...exceptions.entries()].filter(
      ([, item]) => item.rules.includes(rule) && covers(item, includes),
    );
    for (const [index] of declared) {
      used.add(`${index}:${rule}`);
    }
    if (declared.length === 0) {
      const scope = includes ? ` for ${includes.join(", ")}` : "";
      findings.push({
        file,
        rule: "undeclared-exception",
        message: `${rule} is weakened${scope} without a declared exception`,
      });
    }
  }
  const listed = new Set<string>();
  for (const [index, exception] of exceptions.entries()) {
    for (const rule of exception.rules) {
      const scoped = JSON.stringify([rule, exception.includes]);
      if (listed.has(scoped)) {
        findings.push({ file: rootConfig, rule: "duplicate-exception", message: `${rule} is declared twice` });
      }
      listed.add(scoped);
    }
    const name = exception.rules.join(", ");
    if (!exception.reason?.trim()) {
      findings.push({ file: rootConfig, rule: "missing-reason", message: `exception for ${name} has no reason` });
    }
    for (const rule of exception.rules.filter((item) => !used.has(`${index}:${item}`))) {
      findings.push({ file: rootConfig, rule: "stale-exception", message: `exception for ${rule} matches nothing` });
    }
  }
  return [...findings, ...require.flatMap((item) => requirementFindings(item, blocks, extended, rootConfig))];
}
