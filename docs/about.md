---
description: "Which upstream projects the @ternaus packages fork, who wrote the original code, how licenses are kept and how the forks are maintained."
---

# Forks and original authors

This workspace maintains two sets of forks:

- `@ternaus/eslint-plugin-react` is a fork of [jsx-eslint/eslint-plugin-react](https://github.com/jsx-eslint/eslint-plugin-react).
- `@ternaus/openapi-typescript`, `@ternaus/openapi-fetch`, `@ternaus/openapi-react-query`, and `@ternaus/openapi-typescript-helpers` are forks of the packages in [openapi-ts/openapi-typescript](https://github.com/openapi-ts/openapi-typescript).

The OpenAPI generator, Fetch client, and type helpers were originally authored by Drew Powers and contributors. React Query was originally authored by Martin Paucot and contributors. React lint rules retain the authorship and license notices from jsx-eslint/eslint-plugin-react.

The complete upstream Git histories and package MIT licenses are preserved. See the [merged repository](https://github.com/ternaus/js-tools) for commits and the license file in each package for its original copyright notice.

## Maintenance of these forks

[Vladimir Iglovikov](https://github.com/ternaus) maintains the `@ternaus` forks, updates their supported tool versions, fixes bugs, and manages releases. The forks target React 19, ESLint 10, Node.js 24.15+ and 26, and TypeScript 7 checks. The OpenAPI generator uses TypeScript 6 internally for its AST API.

[Buy Vladimir a coffee through GitHub Sponsors](https://github.com/sponsors/ternaus) to support ongoing maintenance of these forks.
