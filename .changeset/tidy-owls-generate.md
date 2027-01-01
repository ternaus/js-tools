---
"@ternaus/openapi-typescript": patch
---

Fix code generation and the CLI:

- `--check` compares every Redocly `apis` output and fails if any is stale; without an output file it is an error.
- `#`, `?` and `%` work in file paths and the working directory.
- Relative `$ref`s in object and stdin input resolve from the working directory (`cwd`), not from its parent.
- Defaults make properties required in schemas whose names contain `parameters` or `requestBody`.
- Colliding `--enum`, `--enum-values` and `--root-types` names get a `_2` suffix, and names that are not identifiers are fixed. `--root-types-no-schema-prefix` keeps the prefix for a name that starts with a digit.
- An inherited discriminator property is declared once.
- Errors print a message without a stack trace (set `DEBUG` to see it), and `--help` lists `--generate-path-params`.
