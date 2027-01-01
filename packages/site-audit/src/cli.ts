import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { type AuditOptions, audit, CHECKS } from "./index.js";

const HELP = `Usage: site-audit [directory | url] [options]

  --config <file>    JSON or JavaScript config file
  --origin <origin>  Canonical origin; required for a directory
  --base <path>      Base path, such as /docs/
  --against <url>    Live release; fail if a published page is missing from the candidate
  --disable <check>  Skip a check (repeatable): ${Object.keys(CHECKS).join(", ")}
  --help             Show this help
`;

const HTTP = /^https?:\/\//i;

/** Audited pages supply parts of each line; a newline or terminal escape in them must not be printed raw. */
const printable = (line: string) =>
  line.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** Relative `dir` and `checks` paths in a config file are relative to that file. */
export async function loadConfig(file: string): Promise<AuditOptions> {
  const absolute = path.resolve(file);
  const config: AuditOptions = absolute.endsWith(".json")
    ? JSON.parse(await readFile(absolute, "utf8"))
    : (await import(pathToFileURL(absolute).href)).default;
  const relative = (value: string) => path.resolve(path.dirname(absolute), value);
  return {
    ...config,
    ...(config.dir && { dir: relative(config.dir) }),
    ...(typeof config.checks === "string" && { checks: relative(config.checks) }),
  };
}

async function readOptions(argv: string[]): Promise<AuditOptions | undefined> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: "string" },
      origin: { type: "string" },
      base: { type: "string" },
      against: { type: "string" },
      disable: { type: "string", multiple: true },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    return;
  }
  if (positionals.length > 1) {
    throw new Error(`Expected one directory or URL, got ${positionals.join(" ")}`);
  }
  const { config: configFile, help: _help, disable, ...flags } = values;
  const config = configFile ? await loadConfig(configFile) : {};
  const [target] = positionals;
  let fromTarget: AuditOptions = {};
  if (target) {
    fromTarget = HTTP.test(target) ? { url: target } : { dir: target, url: undefined };
  }
  return { ...config, ...flags, ...fromTarget, ...(disable && { disable: [...(config.disable ?? []), ...disable] }) };
}

/** Returns the exit code: 0 for a clean site, 1 for failures, 2 when the audit could not run. */
export async function main(argv: string[]): Promise<number> {
  try {
    const options = await readOptions(argv);
    if (!options) {
      process.stdout.write(HELP);
      return 0;
    }
    const { pages, failures } = await audit(options);
    if (failures.length > 0) {
      const lines = failures.map(({ check, url, message }) => printable(`${check}: ${url} ${message}`));
      process.stderr.write(`${lines.join("\n")}\n${failures.length} failure(s) on ${pages} pages\n`);
      return 1;
    }
    process.stdout.write(`Audited ${pages} pages: no failures\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${printable(`site-audit: ${(error as Error).message}`)}\n`);
    return 2;
  }
}
