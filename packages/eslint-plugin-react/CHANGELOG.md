# @ternaus/eslint-plugin-react

## 9.1.0

### Minor Changes

- [#64](https://github.com/ternaus/js-tools/pull/64) [`fadb8d6`](https://github.com/ternaus/js-tools/commit/fadb8d6b7277789c4e9d3f72fc1aa10478617bae) Thanks [@ternaus](https://github.com/ternaus)! - Add `react/no-fetch-in-effect`, which reports data loading with `fetch` inside `useEffect` and `useLayoutEffect`. It is enabled in the `all` config, not in `recommended`.

  Rules that resolve React imports no longer rescan a binding's references on every call, which was quadratic in large modules.

## 9.0.3

### Patch Changes

- [#61](https://github.com/ternaus/js-tools/pull/61) [`1be8a80`](https://github.com/ternaus/js-tools/commit/1be8a80a6811850c9aca09a865af211e933ea3e7) Thanks [@ternaus](https://github.com/ternaus)! - Fix crashes, broken autofix output, false positives, and missed reports:
  - `jsx-no-constructed-context-values` no longer overflows the stack on self-referencing initializers or takes exponential time on branching ones, and reports `<Context.Provider>`, `createElement`, `satisfies`, and `!` values.
  - The `no-implicit-ref-callback-return` autofix handles doubled parentheses and destructuring assignments and keeps comments.
  - `prefer-use-state-lazy-initialization` ignores arguments that call a hook, and `Boolean()`, `Number()`, and `String()` of plain values.
  - Components wrapped in `memo` or `forwardRef`, or named with a leading underscore, or returning React's `createElement`, are recognized.
  - Computed static names such as `A['propTypes']`, `{[`value`]: v}`, `this['state']`, `Context['Provider']`, and `React['createElement']` are followed.
  - Aliased hook imports such as `useId as id` count as hooks.
  - `jsx-no-constructed-context-values` follows alias chains of any length.
  - `no-direct-mutation-state` reports `delete`, destructuring, loop targets, and `this.state!`.
  - `no-misspelled-lifecycle-methods` checks class fields that hold a function.
  - Rules that look up the same component repeatedly now read its body once.

## 9.0.2

### Patch Changes

- [#26](https://github.com/ternaus/js-tools/pull/26) [`20673d3`](https://github.com/ternaus/js-tools/commit/20673d3cb9eec08e21ffca912ff7666e277bd62e) Thanks [@ternaus](https://github.com/ternaus)! - `no-invalid-html-attribute` no longer reports markup that WHATWG HTML or React allows:
  - attributes such as `width` and `height` on `<canvas>`, `sizes` on `<img>`, `href` on `<area>` and `value` on `<li>`;
  - keywords in any ASCII case, such as `charSet="UTF-8"` and `method="POST"`;
  - `contentEditable="plaintext-only"`, and the empty string for `contentEditable`, `spellCheck`, `crossOrigin` and `preload`;
  - `href` on a React `<style>`.

  Since `<meter>` gained its attributes, `low`, `high` and `optimum` are reported on other elements.

- [#23](https://github.com/ternaus/js-tools/pull/23) [`dd2614b`](https://github.com/ternaus/js-tools/commit/dd2614b9ed83127238b1dd6611346146f22b384e) Thanks [@ryanzigler](https://github.com/ryanzigler)! - `no-invalid-html-attribute` accepts `value` and `max` on `<progress>`, `value`, `min`, `max`, `low`, `high` and `optimum` on `<meter>`, and `value` on `<data>`, per their WHATWG element definitions.

## 9.0.1

### Patch Changes

- [#12](https://github.com/ternaus/js-tools/pull/12) [`01e9001`](https://github.com/ternaus/js-tools/commit/01e9001f47a027820d13c43cbfc7842463545a1e) Thanks [@ternaus](https://github.com/ternaus)! - Use non-capturing regular-expression groups when detecting React functions and refresh the packaged README formatting. Rule diagnostics are unchanged.

## 9.0.0

### Major Changes

- Move the React plugin into the shared JavaScript tools workspace. Require Node.js 24.15+ or 26 and check declarations with TypeScript 7. The package name, React namespace, and React 19 / ESLint 10 rule contract are preserved.

  Recognize static computed property keys such as `["value"]`, `["onChange"]`, and `["href"]` in createElement calls. Controlled inputs and HTML attribute validation share the same property-name resolver.
