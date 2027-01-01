import { readFileSync } from "node:fs";
import path from "node:path";

import { type Document, isAlias, isMap, isScalar, isSeq, LineCounter, parseDocument, type YAMLMap } from "yaml";

import { repositoryFiles } from "./files.js";
import type { Finding } from "./finding.js";

const WORKFLOW = /(?:^|[/\\])\.github[/\\]workflows[/\\][^/\\]+\.ya?ml$/u;
const ACTION = /(?:^|[/\\])action\.ya?ml$/u;
const PINNED_ACTION = /^[^\s@]+@[a-f0-9]{40}$/u;
const PINNED_IMAGE = /^docker:\/\/[^\s@]+@sha256:[a-f0-9]{64}$/u;

type Report = (node: unknown, rule: string, message: string) => void;
type Resolve = (node: unknown) => unknown;

interface Context {
  report: Report;
  /** Follows a YAML alias to its anchored node. */
  resolve: Resolve;
}

function checkUses(step: YAMLMap, { report, resolve }: Context): void {
  const node = resolve(step.get("uses", true));
  if (!(isScalar(node) && typeof node.value === "string") || node.value.startsWith("./")) {
    return;
  }
  const pattern = node.value.startsWith("docker://") ? PINNED_IMAGE : PINNED_ACTION;
  if (!pattern.test(node.value)) {
    report(node, "unpinned-action", `${node.value} is not pinned to a full commit SHA or image digest`);
  }
}

function checkSteps(owner: YAMLMap, context: Context): void {
  const steps = context.resolve(owner.get("steps", true));
  for (const item of isSeq(steps) ? steps.items : []) {
    const step = context.resolve(item);
    if (isMap(step)) {
      checkUses(step, context);
    }
  }
}

/** A workflow-level block is inherited by every job, so it may only read or grant nothing. */
function isReadOnly(permissions: unknown, resolve: Resolve): boolean {
  return (
    isMap(permissions) &&
    permissions.items.every(({ value }) => {
      const level = resolve(value);
      return isScalar(level) && (level.value === "read" || level.value === "none");
    })
  );
}

function checkWorkflow(workflow: YAMLMap, context: Context): void {
  const { report, resolve } = context;
  const jobs = resolve(workflow.get("jobs", true));
  if (!isMap(jobs)) {
    report(workflow, "missing-jobs", "workflow declares no jobs");
    return;
  }
  const shared = resolve(workflow.get("permissions", true));
  if (isScalar(shared) && String(shared.value).endsWith("-all")) {
    report(shared, "broad-permissions", `workflow-level ${shared.value} is not least privilege`);
  }
  for (const { key, value } of jobs.items) {
    const job = resolve(value);
    if (!isMap(job)) {
      continue;
    }
    const id = String(key);
    const own = resolve(job.get("permissions", true));
    if (own === undefined) {
      if (!isReadOnly(shared, resolve)) {
        const detail = shared === undefined ? "has no permissions" : "inherits workflow-level permissions that write";
        report(key, "job-permissions", `job ${id} ${detail}; declare its permissions`);
      }
    } else if (isScalar(own) && String(own.value).endsWith("-all")) {
      report(own, "broad-permissions", `job ${id} uses ${own.value}`);
    }
    checkUses(job, context);
    checkSteps(job, context);
  }
}

function resolver(document: Document): Resolve {
  return (node) => (isAlias(node) ? node.resolve(document) : node);
}

/** Checks the source of one workflow, or of a composite action when `file` is an `action.yml`. */
export function checkWorkflowSource(file: string, source: string): Finding[] {
  const lineCounter = new LineCounter();
  const document = parseDocument(source, { lineCounter });
  const [error] = document.errors;
  if (error) {
    return [{ file, rule: "invalid-yaml", message: error.message }];
  }
  const findings: Finding[] = [];
  const report: Report = (node, rule, message) => {
    const offset = (node as { range?: [number, number, number] }).range?.[0];
    findings.push({ file, rule, message, ...(offset === undefined ? {} : { line: lineCounter.linePos(offset).line }) });
  };
  const { contents } = document;
  if (!isMap(contents)) {
    return [{ file, rule: "invalid-yaml", message: "expected a YAML mapping" }];
  }
  const context: Context = { report, resolve: resolver(document) };
  if (ACTION.test(file) && !WORKFLOW.test(file)) {
    const runs = context.resolve(contents.get("runs", true));
    if (isMap(runs)) {
      checkSteps(runs, context);
    }
  } else {
    checkWorkflow(contents, context);
  }
  return findings;
}

/** Reports unpinned actions and jobs without least-privilege permissions. */
export function checkWorkflows(root: string): Finding[] {
  return repositoryFiles(root)
    .filter((file) => WORKFLOW.test(file) || ACTION.test(file))
    .flatMap((file) => checkWorkflowSource(file, readFileSync(path.join(root, file), "utf8")));
}
