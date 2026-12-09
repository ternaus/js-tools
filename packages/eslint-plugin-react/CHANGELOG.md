# @ternaus/eslint-plugin-react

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
