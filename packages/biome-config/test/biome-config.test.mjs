import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";

import { packedConsumer } from "../../../scripts/packed-consumer.mjs";
import { EXCEPTIONS } from "../exceptions.mjs";
import { enabledRules } from "../scripts/generate.mjs";

const require = createRequire(import.meta.url);
const biome = require.resolve("@biomejs/biome/bin/biome");
const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const excepted = EXCEPTIONS.flatMap(({ rules }) => rules);
const EXTENDS = { extends: ["@ternaus/biome-config/biome"] };
let project;

function lint(file) {
  const { status, stdout } = spawnSync(process.execPath, [biome, "lint", "--reporter=json", file], {
    cwd: project.directory,
    encoding: "utf8",
  });
  return { status, rules: JSON.parse(stdout).diagnostics.map(({ category }) => category) };
}

before(async () => {
  project = await packedConsumer({
    packed: [packageRoot],
    files: {
      "biome.json": JSON.stringify(EXTENDS),
      // `useNumberNamespace` is `info` by Biome's default, `useBlockStatements` is `warn`.
      "src/severity.js": "export const parse = (text) => parseInt(text, 10);\n",
      "src/exception.js": "export default function page() {\n  return process.env.SITE_NAME;\n}\n",
      "e2e/home.spec.js": 'it("loads", () => {});\n',
      "node.test.mjs": 'import { it } from "node:test";\n\nit("loads", (context) => context.skip());\n',
    },
  });
});

after(() => project.remove());

it("every exception names a rule once and states a reason", () => {
  assert.equal(new Set(excepted).size, excepted.length);
  assert.ok(EXCEPTIONS.every(({ reason }) => reason.length > 0));
});

it("a project that extends the package gets every rule except the exceptions", async () => {
  const enabled = new Set(await enabledRules(project.directory));
  assert.ok(enabled.has("correctness/useExhaustiveDependencies"));
  assert.deepEqual(
    excepted.filter((rule) => enabled.has(rule)),
    [],
  );
});

it("a rule Biome reports as info by default fails the lint", () => {
  const { status, rules } = lint("src/severity.js");
  assert.equal(status, 1);
  assert.ok(rules.includes("lint/style/useNumberNamespace"), rules.join(", "));
});

it("the exceptions are not reported", () => {
  assert.deepEqual(lint("src/exception.js"), { status: 0, rules: [] });
});

it("the project can override a rule", async () => {
  await writeFile(
    join(project.directory, "biome.json"),
    JSON.stringify({ ...EXTENDS, linter: { rules: { style: { useNumberNamespace: "off" } } } }),
  );
  assert.ok(!lint("src/severity.js").rules.includes("lint/style/useNumberNamespace"));
});

it("end-to-end tests are named with Playwright's `test`", () => {
  assert.ok(lint("e2e/home.spec.js").rules.includes("lint/style/useConsistentTestIt"));
});

it("a node:test context parameter is not a done callback", () => {
  assert.ok(!lint("node.test.mjs").rules.includes("lint/suspicious/noDoneCallback"));
});
