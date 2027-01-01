import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";

import { packedConsumer } from "../../../scripts/packed-consumer.mjs";
import { enabledRules } from "../../biome-config/scripts/generate.mjs";
import owned from "../src/biome-owned.json" with { type: "json" };

const require = createRequire(import.meta.url);
const biome = require.resolve("@biomejs/biome/bin/biome");
const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const biomeConfigRoot = fileURLToPath(new URL("../../biome-config/", import.meta.url));

const REQUIRED = ["eslint", "@eslint/js", "globals", "eslint-plugin-react-hooks", "@ternaus/eslint-plugin-react"];
const OPTIONAL = [
  "typescript",
  "typescript-eslint",
  "@next/eslint-plugin-next",
  "@vitest/eslint-plugin",
  "eslint-plugin-playwright",
];

/** Runs ESLint inside a project and returns `file: rule severity` for every message. */
const REPORT = `import { ESLint } from 'eslint';
const results = await new ESLint().lintFiles(['.']);
console.log(JSON.stringify(results.flatMap(({ filePath, messages }) =>
  messages.map(({ ruleId, severity, message }) =>
    \`\${filePath.slice(process.cwd().length + 1).replaceAll('\\\\', '/')}: \${ruleId ?? message} \${severity}\`))));
`;

const FILES = {
  "biome.json": '{ "extends": ["@ternaus/biome-config/biome"] }\n',
  "tsconfig.json":
    '{ "compilerOptions": { "strict": true, "jsx": "preserve", "module": "esnext", "moduleResolution": "bundler", "noEmit": true }, "include": ["src", "apps"] }\n',
  "eslint.config.mjs": `import ternaus from '@ternaus/eslint-config';
import next from '@ternaus/eslint-config/next';
import playwright from '@ternaus/eslint-config/playwright';
import typed from '@ternaus/eslint-config/typed';
import vitest from '@ternaus/eslint-config/vitest';

export default ternaus(
  { ignores: ['report.mjs'] },
  typed({ tsconfigRootDir: import.meta.dirname }),
  next(),
  vitest(),
  playwright(),
  { rules: { "no-restricted-imports": ["error", "server-only"] } },
);
`,
  "report.mjs": REPORT,
  // Biome owns the unused variable and the missing alt text; the href on a div belongs to ESLint.
  "src/card.tsx": `export function Card() {
  const unused = 1;
  return (
    <div href="/docs">
      <img src="/a.png" />
      <link rel="stylesheet" href="/card.css" />
    </div>
  );
}
`,
  "src/save.ts": `export async function save(): Promise<void> {
  await Promise.resolve();
}
export function submit(): void {
  save();
}
`,
  "src/save.test.ts": `export {};
declare function expect(value: number, message: string): { toBe: (expected: number) => void };
declare function it(name: string, body: () => void): void;
it('explains a failure', () => {
  expect(1, 'why it failed').toBe(1);
});
// it('saves twice', () => {});
`,
  // Biome's restriction rule bans nothing until configured, so the project's ban stays in ESLint.
  "src/client.js": `import "server-only";\n`,
  "apps/site/e2e/home.spec.ts": `export {};
declare function test(name: string, body: (fixtures: { page: { pause: () => Promise<void> } }) => Promise<void>): void;
test('home', async ({ page }) => {
  await page.pause();
});
`,
};

let project;
let messages;

function linked(names) {
  return Object.fromEntries(names.map((name) => [name, join(packageRoot, "node_modules", name)]));
}

function report(directory) {
  return JSON.parse(execFileSync(process.execPath, ["report.mjs"], { cwd: directory, encoding: "utf8" }));
}

before(async () => {
  project = await packedConsumer({
    packed: [packageRoot, biomeConfigRoot],
    linked: linked([...REQUIRED, ...OPTIONAL]),
    files: FILES,
  });
  messages = report(project.directory);
});

after(() => project.remove());

it("ESLint switches a rule off only when the shared Biome config enables its replacement", async () => {
  const enabled = new Set(await enabledRules(project.directory));
  const uncovered = Object.entries(owned).filter(([, rules]) => !rules.every((rule) => enabled.has(rule)));
  assert.deepEqual(uncovered, []);
  assert.ok(Object.keys(owned).includes("react-hooks/exhaustive-deps"));
});

it("ESLint reports what Biome does not, and leaves what Biome owns", () => {
  assert.ok(messages.includes("src/card.tsx: react/no-invalid-html-attribute 2"), messages.join("\n"));
  assert.ok(messages.includes("src/save.ts: @typescript-eslint/no-floating-promises 2"), messages.join("\n"));
  assert.deepEqual(
    messages.filter((message) => Object.keys(owned).some((rule) => message.includes(`: ${rule} `))),
    [],
  );
});

it("a project's restrictions keep running", () => {
  assert.ok(messages.includes("src/client.js: no-restricted-imports 2"), messages.join("\n"));
});

it("the opt-in Vitest and Next.js rules report, and their warnings are errors", () => {
  assert.ok(messages.includes("src/save.test.ts: vitest/no-commented-out-tests 2"), messages.join("\n"));
  assert.ok(!messages.some((message) => message.includes("vitest/valid-expect")), messages.join("\n"));
  // A warning in the Next.js config.
  assert.ok(messages.includes("src/card.tsx: @next/next/no-css-tags 2"), messages.join("\n"));
  assert.deepEqual(
    messages.filter((message) => !message.endsWith(" 2")),
    [],
  );
});

it("the Playwright rules apply to end-to-end tests", () => {
  assert.ok(
    messages.some((message) => message.startsWith("apps/site/e2e/home.spec.ts: playwright/")),
    messages.join("\n"),
  );
});

it("Biome reports what ESLint leaves to it", () => {
  const { status, stdout } = spawnSync(process.execPath, [biome, "lint", "--reporter=json", "src/card.tsx"], {
    cwd: project.directory,
    encoding: "utf8",
  });
  const categories = JSON.parse(stdout).diagnostics.map(({ category }) => category);
  assert.equal(status, 1);
  assert.ok(categories.includes("lint/correctness/noUnusedVariables"), categories.join(", "));
  assert.ok(categories.includes("lint/a11y/useAltText"), categories.join(", "));
});

it("babel() parses TypeScript without typescript-eslint, and a fetch in an effect fails", async () => {
  const plain = await packedConsumer({
    packed: [packageRoot, biomeConfigRoot],
    linked: linked([...REQUIRED, "@babel/core", "@babel/eslint-parser"]),
    files: {
      "eslint.config.mjs": `import ternaus from '@ternaus/eslint-config';
import babel from '@ternaus/eslint-config/babel';

export default ternaus({ ignores: ['report.mjs'] }, babel());
`,
      "report.mjs": REPORT,
      "types.d.ts": "export declare const name: string;\n",
      "identity.ts": "export const identity = <T>(value: T): T => value;\n",
      "card.tsx": `import { useEffect, useState } from "react";
export function Card(): unknown {
  const [name, setName] = useState<string>("");
  useEffect(() => {
    fetch("/name").then(async (response) => setName(await response.text()));
  }, []);
  return <p>{name}</p>;
}
`,
    },
  });
  try {
    assert.deepEqual(report(plain.directory), ["card.tsx: react/no-fetch-in-effect 2"]);
  } finally {
    await plain.remove();
  }
});

it("without the optional plugins the base config lints JavaScript", async () => {
  const plain = await packedConsumer({
    packed: [packageRoot, biomeConfigRoot],
    linked: linked(REQUIRED),
    files: {
      "eslint.config.mjs": `import ternaus from '@ternaus/eslint-config';

export default ternaus({ ignores: ['report.mjs'] });
`,
      "report.mjs": REPORT,
      "card.jsx": 'export const Card = () => <div href="/docs">{missing}</div>;\n',
    },
  });
  try {
    assert.deepEqual(report(plain.directory), ["card.jsx: react/no-invalid-html-attribute 2"]);
  } finally {
    await plain.remove();
  }
});

/** Lints `code.js` (two parameters, `debugger`) in a project with the given `biome.jsonc` and returns the messages. */
async function lintWithBiomeConfig(biomeConfig) {
  const consumer = await packedConsumer({
    packed: [packageRoot, biomeConfigRoot],
    linked: linked(REQUIRED),
    files: {
      "biome.jsonc": biomeConfig,
      "eslint.config.mjs": `import ternaus from '@ternaus/eslint-config';

export default ternaus({ ignores: ['report.mjs'] }, { rules: { 'max-params': ['error', 1], 'no-debugger': 'error' } });
`,
      "report.mjs": REPORT,
      "code.js": "export const add = (a, b) => a + b;\ndebugger;\n",
    },
  });
  try {
    return report(consumer.directory);
  } finally {
    await consumer.remove();
  }
}

it("a rule stays on in ESLint when the project turns its Biome replacement off", async () => {
  const config =
    '{ /* comment */ "linter": { "rules": { "complexity": { "useMaxParams": "off", // reason\n }, }, }, }\n';
  assert.deepEqual(await lintWithBiomeConfig(config), ["code.js: max-params 2"]);
});

it("a null group, a disabled JavaScript linter or recommended: false keep ESLint's rules on", async () => {
  assert.deepEqual(await lintWithBiomeConfig('{ "linter": { "rules": { "complexity": null } } }\n'), []);
  const disabled = '{ "javascript": { "linter": { "enabled": false } } }\n';
  assert.deepEqual(await lintWithBiomeConfig(disabled), ["code.js: max-params 2", "code.js: no-debugger 2"]);
  const recommended = '{ "linter": { "rules": { "suspicious": { "recommended": false } } } }\n';
  assert.deepEqual(await lintWithBiomeConfig(recommended), ["code.js: no-debugger 2"]);
});

it("a group enabled as a whole wins over a global preset of none", async () => {
  const config = '{ "linter": { "rules": { "preset": "none", "suspicious": "error" } } }\n';
  assert.deepEqual(await lintWithBiomeConfig(config), ["code.js: max-params 2"]);
});

it("rules turned off by a group preset or in an override stay on in ESLint", async () => {
  const preset = '{ "linter": { "rules": { "suspicious": { "preset": "none" } } } }\n';
  assert.deepEqual(await lintWithBiomeConfig(preset), ["code.js: no-debugger 2"]);
  const override =
    '{ "overrides": [{ "includes": ["**/*.js"], "linter": { "rules": { "complexity": { "useMaxParams": "off" } } } }] }\n';
  assert.deepEqual(await lintWithBiomeConfig(override), ["code.js: max-params 2"]);
});
