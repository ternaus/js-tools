# @ternaus/biome-config

## 0.1.1

### Patch Changes

- [#72](https://github.com/ternaus/js-tools/pull/72) [`5641e67`](https://github.com/ternaus/js-tools/commit/5641e678697d6d33f1ab161013efd8a63774455d) Thanks [@ternaus](https://github.com/ternaus)! - Turn `noDoneCallback` off in `*.test.mjs`: `node:test` passes a context to its callbacks.

## 0.1.0

### Minor Changes

- [#67](https://github.com/ternaus/js-tools/pull/67) [`0ff4677`](https://github.com/ternaus/js-tools/commit/0ff4677a3cbfadd450de5596cd90f7e89a4366dd) Thanks [@ternaus](https://github.com/ternaus)! - First release: a shared Biome configuration (`preset: all` with documented exceptions, every rule an error) and an ESLint 10 flat config that leaves out what Biome reports, promotes warnings to errors, and composes with `@ternaus/eslint-plugin-react` and `react-hooks`.
