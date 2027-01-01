---
"@ternaus/eslint-plugin-react": minor
---

Add `react/no-fetch-in-effect`, which reports data loading with `fetch` inside `useEffect` and `useLayoutEffect`. It is enabled in the `all` config, not in `recommended`.

Rules that resolve React imports no longer rescan a binding's references on every call, which was quadratic in large modules.
