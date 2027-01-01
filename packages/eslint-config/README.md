# @ternaus/eslint-config

ESLint 10 flat config for projects that lint with Biome. It switches off every ESLint rule Biome already reports, turns warnings into errors, and adds [`@ternaus/eslint-plugin-react`](https://github.com/ternaus/js-tools/tree/main/packages/eslint-plugin-react) (recommended rules and `react/no-fetch-in-effect`) and `eslint-plugin-react-hooks`.

Use it together with [`@ternaus/biome-config`](https://github.com/ternaus/js-tools/tree/main/packages/biome-config). The rules it switches off are checked by Biome only when Biome runs with that configuration.

## Use

```sh
pnpm add -D eslint @ternaus/eslint-config @ternaus/biome-config @biomejs/biome
```

```js
// eslint.config.mjs
import ternaus from "@ternaus/eslint-config";

export default ternaus();
```

This lints JavaScript and JSX. Everything else is opt-in, and each entry needs its own plugin installed:

| Import                              | Adds                                 | Install                              |
| ----------------------------------- | ------------------------------------ | ------------------------------------ |
| `@ternaus/eslint-config/typescript` | TypeScript without type information  | `typescript-eslint` `typescript`     |
| `@ternaus/eslint-config/typed`      | Type-checked TypeScript rules        | `typescript-eslint` `typescript`     |
| `@ternaus/eslint-config/babel`      | TypeScript parsing through Babel     | `@babel/eslint-parser` `@babel/core` |
| `@ternaus/eslint-config/next`       | Next.js Core Web Vitals              | `@next/eslint-plugin-next`           |
| `@ternaus/eslint-config/vitest`     | Vitest recommended, in test files    | `@vitest/eslint-plugin`              |
| `@ternaus/eslint-config/playwright` | Playwright recommended, under `e2e/` | `eslint-plugin-playwright`           |

`typescript-eslint` does not support TypeScript 7 yet. Install TypeScript 6 for linting, or, on TypeScript 7, use `babel()`, which parses TypeScript but adds no TypeScript rules.

```js
import ternaus from "@ternaus/eslint-config";
import next from "@ternaus/eslint-config/next";
import playwright from "@ternaus/eslint-config/playwright";
import typed from "@ternaus/eslint-config/typed";
import vitest from "@ternaus/eslint-config/vitest";

export default ternaus(
  { ignores: ["public/**"] },
  typed({ tsconfigRootDir: import.meta.dirname }),
  next(),
  vitest(),
  playwright({ files: ["tests/browser/**/*.ts"] }),
  { settings: { next: { rootDir: ["apps/website/"] } } },
);
```

`typed()` uses the TypeScript project service, so every linted TypeScript file must belong to a `tsconfig.json`. For other layouts, add an entry that sets `languageOptions.parserOptions` to `{ projectService: false, project: [...] }`.

Do not combine `next()` with `eslint-config-next`: both register a `react` plugin.

## Override

`ternaus()` switches Biome's rules off after your entries, so an entry passed to it cannot turn one back on. Append to the result instead:

```js
export default [...ternaus({ rules: { "react-hooks/refs": "off" } }), { rules: { "no-debugger": "error" } }];
```

The other exports are the building blocks: `base`, `biomeOwned`, `promoteWarnings(configs)` and `finalize(...configs)`, which applies the last two to a configuration of your own.

## Which rules are off

[`src/biome-owned.json`](https://github.com/ternaus/js-tools/blob/main/packages/eslint-config/src/biome-owned.json) maps each one to the Biome rules that replace it, for ESLint core, `typescript-eslint`, React, React Hooks, `jsx-a11y`, Next.js, Vitest, Playwright, Testing Library, `import`, Unicorn, SonarJS and TanStack Query. Entries for plugins you do not install have no effect.

The file is generated with `biome migrate eslint`. A rule is listed only when every replacement is enabled by `@ternaus/biome-config`, and only when Biome ports the ESLint rule, apart from a few reviewed "inspired by" rules. So rules whose Biome version is still in `nursery`, such as `@typescript-eslint/no-floating-promises`, stay in ESLint. So do restriction rules such as `no-restricted-imports`: Biome's versions ban nothing until you configure them.

`ternaus()` reads the Biome configuration (`biome.json`, `biome.jsonc`, `.biome.json` or `.biome.jsonc`) from the directory ESLint runs in or the nearest parent that has one. When the project turns one of a rule's replacements off (`"complexity/useMaxParams": "off"`, a group, a `preset` of `none`, or the linter), at the top level or in any of its `overrides`, the ESLint rule stays on, so the check is not lost. Settings inherited through `extends` are not read, and neither are `files.includes` or `linter.includes`: a file Biome skips loses the ESLint rules that Biome replaces, unless you append them.
