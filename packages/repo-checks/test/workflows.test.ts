import { afterAll, describe, expect, test } from "vitest";

import { checkWorkflowSource, checkWorkflows } from "../src/workflows.js";
import { removeRepositories, repository } from "./helpers.js";

afterAll(removeRepositories);

const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const FILE = ".github/workflows/ci.yml";
const found = (source: string) => checkWorkflowSource(FILE, source).map(({ line, rule }) => `${line} ${rule}`);
const job = (permissions: string, uses: string) =>
  `jobs:\n  test:\n    runs-on: ubuntu-latest\n${permissions}    steps:\n      - uses: ${uses}\n`;

describe("checkWorkflowSource", () => {
  test("accepts pinned actions, local actions, digests, and read-only workflow permissions", () => {
    const source = `permissions:\n  contents: read\n  packages: none\n${job("", `actions/checkout@${SHA} # v7`)}      - uses: ./.github/actions/setup\n      - uses: docker://alpine@sha256:${"a".repeat(64)}\n`;
    expect(found(source)).toEqual([]);
    expect(found(`permissions: {}\n${job("", `actions/checkout@${SHA}`)}`)).toEqual([]);
  });

  test.each(["actions/checkout@v7", "actions/checkout@3d3c42e", "actions/checkout", "docker://alpine:3"])(
    "reports the unpinned %s",
    (uses) => {
      expect(found(job("    permissions: {}\n", uses))).toEqual(["6 unpinned-action"]);
    },
  );

  test("reports an unpinned reusable workflow", () => {
    expect(found("jobs:\n  call:\n    permissions: {}\n    uses: owner/repo/.github/workflows/a.yml@main\n")).toEqual([
      "4 unpinned-action",
    ]);
  });

  test.each([
    ["", "job-permissions"],
    ["permissions:\n  contents: write\n", "job-permissions"],
    ["permissions: read-all\n", "broad-permissions"],
    ["permissions: write-all\n", "broad-permissions"],
  ])("rejects workflow permissions %j for a job without its own", (permissions, rule) => {
    expect(found(`${permissions}${job("", `a/b@${SHA}`)}`).map((item) => item.split(" ")[1])).toContain(rule);
  });

  test("accepts job permissions that write and rejects write-all", () => {
    expect(found(job("    permissions:\n      contents: write\n", `a/b@${SHA}`))).toEqual([]);
    expect(found(job("    permissions: write-all\n", `a/b@${SHA}`))).toEqual(["4 broad-permissions"]);
  });

  test("reports invalid YAML and a workflow without jobs", () => {
    expect(found("jobs: [")).toEqual(["undefined invalid-yaml"]);
    expect(found("on: push\n")).toEqual(["1 missing-jobs"]);
  });
});

test("checkWorkflows reads workflows and composite actions", () => {
  const root = repository({
    [FILE]: job("    permissions: {}\n", "a/b@v1"),
    ".github/actions/setup/action.yml": "runs:\n  using: composite\n  steps:\n    - uses: a/b@v1\n",
    "docs/example.yml": job("", "a/b@v1"),
  });
  expect(checkWorkflows(root).map(({ file }) => file)).toEqual([".github/actions/setup/action.yml", FILE]);
});
