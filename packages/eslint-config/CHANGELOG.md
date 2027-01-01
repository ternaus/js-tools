# @ternaus/eslint-config

## 0.2.1

### Patch Changes

- [#75](https://github.com/ternaus/js-tools/pull/75) [`f4cf30e`](https://github.com/ternaus/js-tools/commit/f4cf30e979044fa7aed5e42783af0de462195a04) Thanks [@ternaus](https://github.com/ternaus)! - `ternaus()` keeps an ESLint rule on when the project's `biome.json` or `biome.jsonc` turns off its Biome replacement.

## 0.2.0

### Minor Changes

- [#72](https://github.com/ternaus/js-tools/pull/72) [`5641e67`](https://github.com/ternaus/js-tools/commit/5641e678697d6d33f1ab161013efd8a63774455d) Thanks [@ternaus](https://github.com/ternaus)! - Report `react/no-fetch-in-effect`, and add `@ternaus/eslint-config/babel` to parse TypeScript 7. Allow Vitest's `expect(value, message)`, and declare the `@biomejs/biome` peer that `biome-config` needs.

### Patch Changes

- Updated dependencies [[`5641e67`](https://github.com/ternaus/js-tools/commit/5641e678697d6d33f1ab161013efd8a63774455d)]:
  - @ternaus/biome-config@0.1.1

## 0.1.0

### Minor Changes

- [#67](https://github.com/ternaus/js-tools/pull/67) [`0ff4677`](https://github.com/ternaus/js-tools/commit/0ff4677a3cbfadd450de5596cd90f7e89a4366dd) Thanks [@ternaus](https://github.com/ternaus)! - First release: a shared Biome configuration (`preset: all` with documented exceptions, every rule an error) and an ESLint 10 flat config that leaves out what Biome reports, promotes warnings to errors, and composes with `@ternaus/eslint-plugin-react` and `react-hooks`.

### Patch Changes

- Updated dependencies [[`fadb8d6`](https://github.com/ternaus/js-tools/commit/fadb8d6b7277789c4e9d3f72fc1aa10478617bae), [`0ff4677`](https://github.com/ternaus/js-tools/commit/0ff4677a3cbfadd450de5596cd90f7e89a4366dd)]:
  - @ternaus/eslint-plugin-react@9.1.0
  - @ternaus/biome-config@0.1.0
