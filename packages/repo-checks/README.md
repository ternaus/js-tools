# @ternaus/repo-checks

Repository checks that a linter cannot make about itself:

- `suppressions`: every `biome-ignore` and `eslint-disable` comment says why.
- `biome`: nothing in the Biome config is weaker than the `all` preset without a declared reason.
- `workflows`: every GitHub action is pinned to a commit SHA, and every job has least-privilege permissions.

Requires Node.js 24.15+ or 26 and a git repository.

## Usage

```sh
pnpm add -D @ternaus/repo-checks
pnpm exec repo-checks
```

Without arguments all three checks run. Name some to run only those:

```sh
repo-checks workflows
repo-checks suppressions biome --root path/to/repository --config path/to/repo-checks.json
```

The exit code is 0 without findings, 1 with findings, and 2 for a usage or configuration error.

The checks read files that git tracks or would add, so ignored build output is skipped. `node_modules` and `.yarn` are always skipped.

## Configuration

`repo-checks.json` in the repository root is optional. It may contain comments, and an unknown option is an error.

```jsonc
{
  "suppressions": {
    // Each reason must contain this ID in addition to its text.
    "idPattern": "Q-LINT-\\d{3}",
    // No suppression at all in these files.
    "forbid": ["packages/core/**"],
    // Not scanned.
    "ignore": ["**/generated/**"]
  },
  "biome": {
    "exceptions": [
      { "rules": ["style/noDefaultExport"], "reason": "Next.js pages export a default." },
      { "rules": ["suspicious/noConsole"], "reason": "Scripts print to the terminal.", "includes": ["scripts/**"] }
    ],
    // Settings a config or override must keep. `includes` of a nested config is ["<its directory>/**"].
    "require": [{ "includes": ["packages/core/**"], "extends": ["@ternaus/biome-config/biome"], "domains": ["react"] }]
  }
}
```

## Suppressions

Script, CSS, JSON and JSONC files are scanned. A directive counts when it starts its comment, as in Biome and ESLint, so the words in a string or in the middle of a sentence are ignored.

```ts
// biome-ignore lint/suspicious/noConsole: the CLI prints its result
// eslint-disable-next-line no-alert -- the browser prompt is the feature
```

## Biome exceptions

The check reads `biome.json` or `biome.jsonc` in the root, nested project configs (`"root": false`), and the local files they extend. A shared package named in `extends` is the accepted baseline: its preset and domains are inherited, it is resolved as Node does from the config's directory, and the rules it switches off need no declaration. A `require` entry judges the resulting `preset` and `domains`; its `extends` asserts that the config still names that baseline.

| Weakening                              | Name in `rules`             |
| -------------------------------------- | --------------------------- |
| A preset other than `all`              | `preset`, `<group>/preset`  |
| A rule or group set to `off` or `info` | `<group>/<rule>`, `<group>` |
| A domain set to anything but `all`     | `domains/<domain>`          |
| `linter.enabled: false`                | `linter`                    |

An exception without `includes` applies everywhere. With `includes`, it applies to overrides whose `includes` are all in that list. An exception that no longer matches anything, or repeats another, is reported.

Not checked: `warn` severities (run Biome with `--error-on-warnings`), rule options, and files excluded through `files.includes` or `linter.includes`.

## Workflows

The check reads `.github/workflows/*.yml` and every `action.yml` for composite actions.

- Each `uses` is a local path, `owner/repo@<40 hex characters>`, or a `docker://` image with a `sha256` digest. This includes GitHub's own actions and reusable workflows. Keep the tag in a comment (`# v7.0.1`) so Renovate can update the pin.
- Each job declares `permissions`, or inherits a workflow-level mapping that only grants `read` or `none` (`{}` grants nothing). `read-all` and `write-all` are rejected. Write scopes belong to the job that uses them; whether a job needs the scopes it declares is left to review.

## Programmatic API

```ts
import { checkBiomeConfig, checkSuppressions, checkWorkflows, loadConfig } from "@ternaus/repo-checks";

const root = process.cwd();
const config = loadConfig(root);
const findings = [
  ...checkSuppressions(root, config.suppressions),
  ...checkBiomeConfig(root, config.biome),
  ...checkWorkflows(root),
];
```

Each finding has `file`, `rule`, `message` and, where known, `line`. `checkWorkflowSource(file, source)` checks one file's text.
