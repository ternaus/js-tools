---
"@ternaus/eslint-plugin-react": patch
---

Fix crashes, broken autofix output, false positives, and missed reports:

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
