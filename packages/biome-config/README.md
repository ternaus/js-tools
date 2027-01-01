# @ternaus/biome-config

The Biome configuration our sites share: every rule (`preset: all`), each reported as an error, except a short list of documented exceptions.

## Use

```sh
pnpm add -D @biomejs/biome @ternaus/biome-config
```

```json
{
  "$schema": "https://biomejs.dev/schemas/2.6.12/schema.json",
  "extends": ["@ternaus/biome-config/biome"],
  "vcs": { "enabled": true, "clientKind": "git", "useIgnoreFile": true }
}
```

In a workspace, a nested `biome.json` that extends the package also needs `"root": false`.

The peer range allows patch releases of one Biome minor: severities and rule lists are generated from it, and a new minor can add rules.

File globs, `vcs`, quote style and other formatter preferences stay in your project. The package sets two-space indentation, a line width of 120 and Tailwind CSS parsing.

## Override

Anything you write after `extends` wins:

```json
{
  "extends": ["@ternaus/biome-config/biome"],
  "linter": { "rules": { "style": { "useFilenamingConvention": "off" } } },
  "javascript": { "globals": ["vi"] },
  "overrides": [{ "includes": ["scripts/**"], "linter": { "rules": { "suspicious": { "noConsole": "off" } } } }]
}
```

`noDoneCallback` is off in `*.test.mjs`, because `node:test` passes a context to its callbacks.

Playwright has no `it`, so the package expects `test` under `e2e/`, and Biome's default `it` elsewhere. Add an override if your Playwright tests live in another directory.

## What differs from `preset: all`

- [`exceptions.mjs`](https://github.com/ternaus/js-tools/blob/main/packages/biome-config/exceptions.mjs) lists every rule that is off, with the reason. The same list is exported as `@ternaus/biome-config/exceptions`.
- Rules that Biome reports as `info` or `warn` by default are raised to `error`: `info` never fails `biome lint`, and `warn` fails it only with `--error-on-warnings`.
- `preset: all` leaves Biome's unstable `nursery` rules off. Use [`@ternaus/eslint-config`](https://github.com/ternaus/js-tools/tree/main/packages/eslint-config) for the checks they would cover, such as floating promises.

## Maintain

`shared.json` is generated from `exceptions.mjs` and the installed Biome. After changing either, run `pnpm --filter @ternaus/biome-config generate`, then the same for `@ternaus/eslint-config`. `pnpm run quality:precommit` fails on a stale file.
