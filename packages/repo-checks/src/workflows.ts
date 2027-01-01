import { readFileSync } from "node:fs";
import path from "node:path";

import { isMap, isScalar, isSeq, LineCounter, parseDocument, type YAMLMap } from "yaml";

import { repositoryFiles } from "./files.js";
import type { Finding } from "./finding.js";

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/u;
const COMPOSITE_ACTION = /^\.github\/actions\/(?:.+\/)?action\.ya?ml$/u;
const PINNED_ACTION = /^[^\s@]+@[a-f0-9]{40}$/u;
const PINNED_IMAGE = /^docker:\/\/[^\s@]+@sha256:[a-f0-9]{64}$/u;

type Report = (node: unknown, rule: string, message: string) => void;

function checkUses(step: YAMLMap, report: Report): void {
  const node = step.get("uses", true);
  if (!(isScalar(node) && typeof node.value === "string") || node.value.startsWith("./")) {
    return;
  }
  const pattern = node.value.startsWith("docker://") ? PINNED_IMAGE : PINNED_ACTION;
  if (!pattern.test(node.value)) {
    report(node, "unpinned-action", `${node.value} is not pinned to a full commit SHA or image digest`);
  }
}

function checkSteps(owner: YAMLMap, report: Report): void {
  const steps = owner.get("steps");
  for (const step of isSeq(steps) ? steps.items : []) {
    if (isMap(step)) {
      checkUses(step, report);
    }
  }
}

/** A workflow-level block is inherited by every job, so it may only read or grant nothing. */
function isReadOnly(permissions: unknown): boolean {
  return (
    isMap(permissions) &&
    permissions.items.every(({ value }) => isScalar(value) && (value.value === "read" || value.value === "none"))
  );
}

function checkWorkflow(workflow: YAMLMap, report: Report): void {
  const jobs = workflow.get("jobs");
  if (!isMap(jobs)) {
    report(workflow, "missing-jobs", "workflow declares no jobs");
    return;
  }
  const shared = workflow.get("permissions", true);
  if (isScalar(shared) && String(shared.value).endsWith("-all")) {
    report(shared, "broad-permissions", `workflow-level ${shared.value} is not least privilege`);
  }
  for (const { key, value: job } of jobs.items) {
    if (!isMap(job)) {
      continue;
    }
    const id = String(key);
    const own = job.get("permissions", true);
    if (own === undefined) {
      if (!isReadOnly(shared)) {
        const detail = shared === undefined ? "has no permissions" : "inherits workflow-level permissions that write";
        report(key, "job-permissions", `job ${id} ${detail}; declare its permissions`);
      }
    } else if (isScalar(own) && String(own.value).endsWith("-all")) {
      report(own, "broad-permissions", `job ${id} uses ${own.value}`);
    }
    checkUses(job, report);
    checkSteps(job, report);
  }
}

/** Checks the source of one workflow or composite action. */
export function checkWorkflowSource(file: string, source: string): Finding[] {
  const lineCounter = new LineCounter();
  const document = parseDocument(source, { lineCounter, merge: true });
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
  if (WORKFLOW.test(file)) {
    checkWorkflow(contents, report);
  } else {
    const runs = contents.get("runs");
    if (isMap(runs)) {
      checkSteps(runs, report);
    }
  }
  return findings;
}

/** Reports unpinned actions and jobs without least-privilege permissions. */
export function checkWorkflows(root: string): Finding[] {
  return repositoryFiles(root)
    .filter((file) => WORKFLOW.test(file) || COMPOSITE_ACTION.test(file))
    .flatMap((file) => checkWorkflowSource(file, readFileSync(path.join(root, file), "utf8")));
}
