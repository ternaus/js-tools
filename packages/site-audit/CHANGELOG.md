# @ternaus/site-audit

## 0.2.0

### Minor Changes

- [#72](https://github.com/ternaus/js-tools/pull/72) [`5641e67`](https://github.com/ternaus/js-tools/commit/5641e678697d6d33f1ab161013efd8a63774455d) Thanks [@ternaus](https://github.com/ternaus)! - Add `overrides` (title and description limits per path), `hashRoutes`, `ignoreImages` and `robotsMeta`, and stop auditing Google and Yandex ownership files as pages. Fix directory audits that reported routes with `@`, `:` or `,` twice, and read files over the 50,000,000-byte limit.

## 0.1.0

### Minor Changes

- [#66](https://github.com/ternaus/js-tools/pull/66) [`5741954`](https://github.com/ternaus/js-tools/commit/5741954a748c52711de17e4e5a9406c811b0d30d) Thanks [@ternaus](https://github.com/ternaus)! - New package: a CLI and API that audit a build directory or a running site — sitemap, canonicals, h1, titles and descriptions, social cards, JSON-LD, internal links and anchors, noindex, robots.txt, and a preflight against the published release.
