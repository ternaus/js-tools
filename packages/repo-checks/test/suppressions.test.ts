import { afterAll, describe, expect, test } from "vitest";

import { checkSuppressions } from "../src/suppressions.js";
import { removeRepositories, repository } from "./helpers.js";

afterAll(removeRepositories);

const rules = (files: Record<string, string>, options = {}) =>
  checkSuppressions(repository(files), options).map(({ file, line, rule }) => `${file}:${line ?? ""} ${rule}`);

describe("checkSuppressions", () => {
  test("accepts suppressions with reasons in every comment form", () => {
    const source = [
      "// biome-ignore lint/suspicious/noConsole: the CLI prints results",
      "/** biome-ignore-all lint: generated */",
      "// biome-ignore-end lint",
      "// eslint-disable-next-line no-console -- the CLI prints results",
      "/* eslint-disable no-alert, no-console -- legacy page */",
      "// eslint-enable",
      "export const view = () => <div>{/* biome-ignore lint: fixture */}</div>;",
    ].join("\n");
    expect(rules({ "a.tsx": source, "b.css": "/* biome-ignore lint: vendor order */\n" })).toEqual([]);
  });

  test.each([
    ["a.ts", "const a = 1; // eslint-disable-line no-unused-vars"],
    ["a.js", "/*\n  eslint-disable\n*/"],
    ["a.ts", "// biome-ignore lint/suspicious/noConsole"],
    ["a.ts", "// biome-ignore lint/suspicious/noConsole:   "],
    ["a.jsx", "export const a = <div>{/* eslint-disable-line */}</div>;"],
    ["a.css", "a { color: red; /* biome-ignore lint/complexity/noImportantStyles: */ }"],
    ["biome.jsonc", "{ // biome-ignore lint\n}"],
    ["a.css", "a { background: url(https://example.com/a.png); } /* biome-ignore lint */"],
  ])("reports a missing reason in %s: %j", (file, source) => {
    expect(rules({ [file]: source })).toEqual([expect.stringContaining("missing-reason")]);
  });

  test("ignores directives inside strings, regular expressions, templates, and prose", () => {
    const source = [
      'const a = "// eslint-disable";',
      "const b = `/* biome-ignore lint */ x`;",
      "const c = /\\/\\/ eslint-disable/;",
      "// Never write eslint-disable here.",
    ].join("\n");
    expect(rules({ "a.ts": source, "a.json": '{ "note": "// biome-ignore" }' })).toEqual([]);
  });

  test("requires the configured ID and a reason beside it", () => {
    const source = [
      "// biome-ignore lint: Q-LINT-001 serialized JSON-LD",
      "// biome-ignore lint: serialized JSON-LD",
      "// biome-ignore lint: Q-LINT-001",
    ].join("\r\n");
    expect(rules({ "a.ts": source }, { idPattern: "Q-LINT-\\d{3}" })).toEqual([
      "a.ts:2 missing-id",
      "a.ts:3 missing-reason",
    ]);
  });

  test("forbids and ignores files by glob", () => {
    const source = "// eslint-disable -- reason\n";
    expect(
      rules({ "src/a.ts": source, "generated/b.ts": "// eslint-disable\n" }, { ignore: ["generated/**"] }),
    ).toEqual([]);
    expect(rules({ "src/a.ts": source }, { forbid: ["src/**"] })).toEqual(["src/a.ts:1 forbidden-suppression"]);
  });

  test("skips ignored files and reports files it cannot parse", () => {
    const vendored = { ".yarn/releases/yarn.cjs": "// eslint-disable\n" };
    expect(rules({ ...vendored, ".gitignore": "out\n", "out/a.js": "// eslint-disable\n" })).toEqual([]);
    expect(rules({ "a.ts": "const = ; // eslint-disable -- reason" })).toContain("a.ts: unparsable");
  });
});
