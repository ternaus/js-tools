import { statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CHECKS, type Limits } from "./checks.js";
import { type Finding, loadSite, type Site } from "./site.js";

export type { Limits } from "./checks.js";
export { CHECKS } from "./checks.js";
export type { Page } from "./parse.js";
export type { Document, Finding, Site } from "./site.js";

export interface CustomCheck {
  name: string;
  /** Return one entry per failure: a message, or a message with the URL it is about. */
  run(site: Site): CustomFailures | Promise<CustomFailures>;
}

export type CustomFailures = Iterable<string | { url?: string; message: string }> | undefined;

export interface AuditOptions {
  /** Build directory to audit. */
  dir?: string;
  /** Running site to audit. Either `dir` or `url` is required; `url` wins. */
  url?: string;
  /** Canonical origin, such as `https://example.com`. Required with `dir`; defaults to the origin of `url`. */
  origin?: string;
  /** Base path. Defaults to the path of `url`, else `/`. */
  base?: string;
  /** Sitemap path relative to the base. */
  sitemap?: string;
  /** Live release that the candidate must not lose pages from. */
  against?: string;
  limits?: Partial<Limits>;
  /** Glob patterns of URL paths relative to the base that the audit skips. */
  ignore?: string[];
  /** Names of checks to skip. */
  disable?: string[];
  /** The host serves `a/index.html` at `a/` (true) or `a` (false). */
  trailingSlash?: boolean;
  /** The host serves `a.html` at `a`. */
  cleanUrls?: boolean;
  /** Extra checks, or the path of a module whose default export lists them. */
  checks?: CustomCheck[] | string;
}

export interface AuditResult {
  pages: number;
  failures: Finding[];
}

export const DEFAULT_LIMITS: Limits = { titleMax: 70, descriptionMin: 90, imageMaxBytes: 600_000 };

const withSlash = (value: string) => (value.endsWith("/") ? value : `${value}/`);

const OPTIONS = new Set([
  "dir",
  "url",
  "origin",
  "base",
  "sitemap",
  "against",
  "limits",
  "ignore",
  "disable",
  "trailingSlash",
  "cleanUrls",
  "checks",
]);

/** A typo must not silently turn a rule off. */
function rejectUnknown(kind: string, names: Iterable<string>, known: Set<string>): void {
  for (const name of names) {
    if (!known.has(name)) {
      throw new Error(`Unknown ${kind} "${name}". Known: ${[...known].join(", ")}`);
    }
  }
}

function siteRoot({ url, origin, base }: AuditOptions): string {
  const canonical = origin ?? url;
  if (!canonical) {
    throw new Error("Set `origin` (--origin) to audit a directory");
  }
  return new URL(withSlash(base ?? (url ? new URL(url).pathname : "/")), new URL(canonical).origin).href;
}

async function customChecks(checks: AuditOptions["checks"]): Promise<CustomCheck[]> {
  if (typeof checks !== "string") {
    return checks ?? [];
  }
  const module = (await import(pathToFileURL(path.resolve(checks)).href)) as { default?: unknown };
  if (!Array.isArray(module.default)) {
    throw new Error(`${checks} must export an array of checks by default`);
  }
  return module.default as CustomCheck[];
}

export async function audit(options: AuditOptions): Promise<AuditResult> {
  rejectUnknown("option", Object.keys(options), OPTIONS);
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  rejectUnknown("limit", Object.keys(limits), new Set(Object.keys(DEFAULT_LIMITS)));
  const extra = await customChecks(options.checks);
  const disabled = new Set(options.disable);
  rejectUnknown("check", disabled, new Set([...Object.keys(CHECKS), ...extra.map((check) => check.name)]));

  let target: { dir: string } | { url: string };
  if (options.url) {
    target = { url: withSlash(new URL(options.url).href) };
  } else if (options.dir) {
    if (!statSync(options.dir, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`Not a directory: ${options.dir}`);
    }
    target = { dir: options.dir };
  } else {
    throw new Error("Set a directory or a URL to audit");
  }

  const site = await loadSite(
    {
      root: siteRoot(options),
      sitemap: options.sitemap ?? "sitemap.xml",
      ignore: options.ignore ?? [],
      trailingSlash: options.trailingSlash ?? true,
      cleanUrls: options.cleanUrls ?? true,
    },
    target,
  );

  const failures: Finding[] = [];
  const context = { site, limits, against: options.against && withSlash(options.against) };
  for (const [name, check] of Object.entries(CHECKS)) {
    if (!disabled.has(name)) {
      const found = await check(context);
      failures.push(
        ...found.sort((a, b) => a.url.localeCompare(b.url)).map((failure) => ({ check: name, ...failure })),
      );
    }
  }
  for (const { name, run } of extra) {
    if (disabled.has(name)) {
      continue;
    }
    try {
      for (const failure of (await run(site)) ?? []) {
        const detail = typeof failure === "string" ? { message: failure } : failure;
        failures.push({ check: name, url: detail.url ?? site.root, message: detail.message });
      }
    } catch (error) {
      failures.push({ check: name, url: site.root, message: `check threw: ${(error as Error).message}` });
    }
  }
  return { pages: site.documents.length, failures };
}
