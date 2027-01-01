import { readFileSync } from "node:fs";
import path from "node:path";

import { parseSync } from "oxc-parser";

import type { SuppressionOptions } from "./config.js";
import { matchesAny, repositoryFiles } from "./files.js";
import type { Finding } from "./finding.js";

interface SourceComment {
  text: string;
  offset: number;
}

const SCRIPT = /\.[cm]?[jt]sx?$/u;
const SCANNED = /\.(?:[cm]?[jt]sx?|css|jsonc?)$/u;
const STYLE = /\.css$/u;
const MENTIONS_DIRECTIVE = /biome-ignore|eslint-disable/u;
// Strings and unquoted URLs are matched so that comment markers inside them are skipped. CSS has no line comments.
const STYLE_TOKEN = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|url\(\s*[^\s"')][^)\n]*\)|\/\*[\s\S]*?\*\//giu;
const JSON_TOKEN = /"(?:\\.|[^"\\\n])*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu;
// A directive counts only at the start of its comment, as in Biome and ESLint.
const COMMENT_PREFIX = /^(?:\/\/|\/\*)[\s*]*/u;
const COMMENT_END = /\*\/$/u;
const BIOME_DIRECTIVE = /^biome-ignore(?:-all|-start)?(?![\w-])(?<rest>[^\n]*)/u;
const ESLINT_DIRECTIVE = /^eslint-disable(?:-next-line|-line)?(?![\w-])(?<rest>[\s\S]*)/u;
const BIOME_REASON = /:(?<reason>[\s\S]*)/u;
const ESLINT_REASON = /(?:^|\s)-{2,}\s(?<reason>[\s\S]*)/u;

function scriptComments(file: string, source: string): { comments: SourceComment[]; failed: boolean } {
  const result = parseSync(file, source, file.endsWith(".js") ? { lang: "jsx" } : {});
  return {
    comments: result.comments.map(({ type, value, start }) => ({
      text: type === "Line" ? `//${value}` : `/*${value}*/`,
      offset: start,
    })),
    failed: result.errors.length > 0,
  };
}

function tokenComments(source: string, token: RegExp): SourceComment[] {
  return Array.from(source.matchAll(token), (match) => ({ text: match[0], offset: match.index })).filter(({ text }) =>
    text.startsWith("/"),
  );
}

function reasonOf(comment: string): { tool: string; reason: string } | undefined {
  const body = comment.replace(COMMENT_END, "").replace(COMMENT_PREFIX, "");
  const biome = BIOME_DIRECTIVE.exec(body);
  if (biome) {
    return { tool: "biome", reason: BIOME_REASON.exec(biome.groups?.rest ?? "")?.groups?.reason?.trim() ?? "" };
  }
  const eslint = ESLINT_DIRECTIVE.exec(body);
  if (eslint) {
    return { tool: "eslint", reason: ESLINT_REASON.exec(eslint.groups?.rest ?? "")?.groups?.reason?.trim() ?? "" };
  }
  return;
}

function problemWith(
  { tool, reason }: { tool: string; reason: string },
  file: string,
  { idPattern, forbid = [] }: SuppressionOptions,
): Omit<Finding, "file" | "line"> | undefined {
  if (matchesAny(file, forbid)) {
    return { rule: "forbidden-suppression", message: "suppressions are forbidden in this file" };
  }
  const id = idPattern ? new RegExp(idPattern, "u") : undefined;
  const explanation = id ? reason.replace(id, "").trim() : reason;
  if (!explanation) {
    const syntax = tool === "biome" ? "`biome-ignore <rule>: reason`" : "`eslint-disable <rule> -- reason`";
    return { rule: "missing-reason", message: `suppression needs a reason: ${syntax}` };
  }
  if (id && !id.test(reason)) {
    return { rule: "missing-id", message: `suppression reason must contain an ID matching ${idPattern}` };
  }
  return;
}

function fileFindings(file: string, source: string, options: SuppressionOptions): Finding[] {
  const { comments, failed } = SCRIPT.test(file)
    ? scriptComments(file, source)
    : { comments: tokenComments(source, STYLE.test(file) ? STYLE_TOKEN : JSON_TOKEN), failed: false };
  const findings: Finding[] = [];
  if (failed) {
    findings.push({ file, rule: "unparsable", message: "cannot parse the file, so its suppressions are unchecked" });
  }
  for (const comment of comments) {
    const directive = reasonOf(comment.text);
    const problem = directive && problemWith(directive, file, options);
    if (problem) {
      findings.push({ file, line: source.slice(0, comment.offset).split("\n").length, ...problem });
    }
  }
  return findings;
}

/** Reports `biome-ignore` and `eslint-disable` comments without a reason. */
export function checkSuppressions(root: string, options: SuppressionOptions = {}): Finding[] {
  return repositoryFiles(root)
    .filter((file) => SCANNED.test(file) && !matchesAny(file, options.ignore ?? []))
    .flatMap((file) => {
      const source = readFileSync(path.join(root, file), "utf8");
      return MENTIONS_DIRECTIVE.test(source) ? fileFindings(file, source, options) : [];
    });
}
