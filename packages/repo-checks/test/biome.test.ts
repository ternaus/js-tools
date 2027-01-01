import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { afterAll, describe, expect, test } from "vitest";

import { checkBiomeConfig } from "../src/biome.js";
import type { BiomeOptions } from "../src/config.js";
import { removeRepositories, repository } from "./helpers.js";

afterAll(removeRepositories);

const config = (value: object) => JSON.stringify(value);
const all = { linter: { rules: { preset: "all" } } };

const messages = (files: Record<string, string>, options: BiomeOptions = {}) =>
  checkBiomeConfig(repository(files), options).map(({ rule, message }) => `${rule}: ${message}`);

describe("checkBiomeConfig", () => {
  test("accepts the all preset, including from a JSONC file with comments", () => {
    expect(messages({ "biome.jsonc": '{ // preset\n "linter": { "rules": { "preset": "all", }, }, }' })).toEqual([]);
  });

  test("requires a Biome config", () => {
    expect(messages({})).toEqual([expect.stringContaining("missing-config")]);
  });

  test.each([
    ["preset", { linter: { rules: { preset: "recommended" } } }],
    ["preset", {}],
    ["style/noDefaultExport", { linter: { rules: { preset: "all", style: { noDefaultExport: "off" } } } }],
    ["style/useNamingConvention", { linter: { rules: { preset: "all", style: { useNamingConvention: "info" } } } }],
    ["style/noVar", { linter: { rules: { preset: "all", style: { noVar: { level: "off" } } } } }],
    ["style", { linter: { rules: { preset: "all", style: "off" } } }],
    ["style/preset", { linter: { rules: { preset: "all", style: { preset: "recommended" } } } }],
    ["domains/react", { linter: { rules: { preset: "all" }, domains: { react: "none" } } }],
    ["linter", { linter: { enabled: false, rules: { preset: "all" } } }],
  ])("reports an undeclared %s weakening", (rule, value) => {
    expect(messages({ "biome.json": config(value) })).toEqual([
      `undeclared-exception: ${rule} is weakened without a declared exception`,
    ]);
    expect(messages({ "biome.json": config(value) }, { exceptions: [{ rules: [rule], reason: "reviewed" }] })).toEqual(
      [],
    );
  });

  test("keeps a scoped exception to its includes", () => {
    const override = (includes: string[]) => ({ includes, linter: { rules: { suspicious: { noConsole: "off" } } } });
    const files = { "biome.json": config({ ...all, overrides: [override(["scripts/**"]), override(["src/**"])] }) };
    const exceptions = [{ rules: ["suspicious/noConsole"], reason: "CLI output", includes: ["scripts/**"] }];
    expect(messages(files, { exceptions })).toEqual([
      "undeclared-exception: suspicious/noConsole is weakened for src/** without a declared exception",
    ]);
    const topLevel = config({ linter: { rules: { preset: "all", suspicious: { noConsole: "off" } } } });
    expect(messages({ "biome.json": topLevel }, { exceptions })).toEqual([
      expect.stringContaining("undeclared-exception"),
      expect.stringContaining("stale-exception"),
    ]);
  });

  test("reports a rule declared twice for the same includes", () => {
    const off = { linter: { rules: { preset: "all", style: { noVar: "off" } } } };
    const exception = { rules: ["style/noVar"], reason: "legacy" };
    expect(messages({ "biome.json": config(off) }, { exceptions: [exception, exception] })).toEqual([
      "duplicate-exception: style/noVar is declared twice",
    ]);
  });

  test("reports stale exceptions and exceptions without a reason", () => {
    const exceptions = [{ rules: ["style/noVar"], reason: " " }];
    expect(messages({ "biome.json": config(all) }, { exceptions })).toEqual([
      "missing-reason: exception for style/noVar has no reason",
      "stale-exception: exception for style/noVar matches nothing",
    ]);
  });

  test("checks local extends and trusts the rules of a shared package", () => {
    const off = config({ linter: { rules: { preset: "all", style: { noVar: "off" } } } });
    const shared = {
      "node_modules/shared/package.json": config({ name: "shared", exports: { "./biome": "./biome.json" } }),
      "node_modules/shared/biome.json": off,
    };
    expect(messages({ ...shared, "biome.json": config({ extends: ["shared/biome"] }) })).toEqual([]);
    const root = repository({ ...shared, "biome.json": config({ extends: ["shared/biome"] }) });
    expect(checkBiomeConfig(path.relative(process.cwd(), root))).toEqual([]);
    expect(messages({ "base.json": off, "biome.json": config({ extends: ["./base.json"] }) })).toEqual([
      expect.stringContaining("style/noVar"),
    ]);
    expect(messages({ "biome.json": config({ ...all, extends: ["absent"] }) })).toEqual([
      "unresolved-extends: cannot resolve extended config absent",
    ]);
  });

  test("checks nested project configs and skips other files named biome.json", () => {
    const off = { linter: { rules: { style: { noVar: "off" } } } };
    expect(messages({ "biome.json": config(all), "fixtures/biome.json": config(off) })).toEqual([]);
    const files = { "biome.json": config(all), "apps/web/biome.json": config({ root: false, ...off }) };
    expect(messages(files)).toEqual([
      "undeclared-exception: style/noVar is weakened for apps/web/** without a declared exception",
    ]);
  });

  test("reports the preset a nested config inherits from a shared package", () => {
    const files = {
      "node_modules/shared/package.json": config({ name: "shared", exports: { ".": "./biome.json" } }),
      "node_modules/shared/biome.json": config({ linter: { rules: { preset: "recommended" } } }),
      "biome.json": config(all),
      "apps/web/biome.json": config({ root: false, extends: ["shared"] }),
    };
    expect(messages(files)).toEqual([
      "undeclared-exception: preset is weakened for apps/web/** without a declared exception",
    ]);
  });

  test("accepts requirements that @ternaus/biome-config meets, without declaring its rules", () => {
    const manifest = createRequire(import.meta.url).resolve("@ternaus/biome-config/package.json");
    const installed = "node_modules/@ternaus/biome-config";
    const entry = "@ternaus/biome-config/biome";
    const includes = ["packages/plugin/**"];
    const require = [{ includes, extends: [entry], preset: "all" as const, domains: ["react", "test"] }];
    const project = (value: object) => ({
      [`${installed}/package.json`]: readFileSync(manifest, "utf8"),
      [`${installed}/shared.json`]: readFileSync(path.join(path.dirname(manifest), "shared.json"), "utf8"),
      "biome.json": config(all),
      "packages/plugin/biome.json": config({ root: false, ...value }),
    });
    const react = { linter: { domains: { react: "all" } } };
    expect(messages(project({ extends: [entry], ...react }), { require })).toEqual([]);
    expect(messages(project({ linter: { rules: { preset: "all" }, domains: { react: "all" } } }), { require })).toEqual(
      [
        `missing-requirement: packages/plugin/** must have extends "${entry}"`,
        'missing-requirement: packages/plugin/** must have domain test set to "all"',
      ],
    );
    const weaker = { extends: [entry], linter: { rules: { preset: "recommended" }, domains: { react: "all" } } };
    expect(messages(project(weaker), { require })).toEqual([
      "undeclared-exception: preset is weakened for packages/plugin/** without a declared exception",
      'missing-requirement: packages/plugin/** must have preset "all"',
    ]);
  });

  test("checks the required preset and domains of a block", () => {
    const includes = ["lib/**"];
    const require = [{ includes, preset: "all" as const, domains: ["react"] }];
    const full = { ...all, overrides: [{ includes, linter: { rules: { preset: "all" }, domains: { react: "all" } } }] };
    expect(messages({ "biome.json": config(full) }, { require })).toEqual([]);
    expect(messages({ "biome.json": config(all) }, { require })).toEqual([
      'missing-requirement: lib/** must have preset "all"',
      'missing-requirement: lib/** must have domain react set to "all"',
    ]);
    const undone = { ...full, overrides: [...full.overrides, { includes, linter: { domains: { react: "none" } } }] };
    expect(messages({ "biome.json": config(undone) }, { require })).toContain(
      'missing-requirement: lib/** must have domain react set to "all"',
    );
  });
});
