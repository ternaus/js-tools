---
"@ternaus/eslint-plugin-react": patch
---

`no-invalid-html-attribute` no longer reports markup that WHATWG HTML or React allows:

- attributes such as `width` and `height` on `<canvas>`, `sizes` on `<img>`, `href` on `<area>` and `value` on `<li>`;
- keywords in any ASCII case, such as `charSet="UTF-8"` and `method="POST"`;
- `contentEditable="plaintext-only"`, and the empty string for `contentEditable`, `spellCheck`, `crossOrigin` and `preload`;
- `href` on a React `<style>`.

Since `<meter>` gained its attributes, `low`, `high` and `optimum` are reported on other elements.
