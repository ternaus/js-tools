#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { styleText } from "node:util";
import { findConfig, loadConfig } from "@redocly/openapi-core";
import { kebabCase } from "change-case";
import parser from "yargs-parser";
import openapiTS, { astToString, COMMENT_HEADER } from "../dist/index.js";

import { createDefaultConfig } from "../dist/lib/redoc.js";
import { error, formatTime, warn } from "../dist/lib/utils.js";

const HELP = `Usage
  $ openapi-typescript [input] [options]

Options
  --help                     Display this
  --version                  Display the version
  --redocly [path], -c       Specify path to Redocly config (default: redocly.yaml)
  --output, -o               Specify output file (if not specified in redocly.yaml)
  --enum                     Export true TS enums instead of unions
  --enum-values              Export enum values as arrays
  --conditional-enums        Only generate true TS enums when enum metadata is available (default: false)
  --dedupe-enums             Dedupe enum types when \`--enum=true\` is set
  --check                    Check that the generated types are up-to-date. (default: false)
  --export-type, -t          Export top-level \`type\` instead of \`interface\`
  --immutable                Generate readonly types
  --additional-properties    Treat schema objects as if \`additionalProperties: true\` is set
  --empty-objects-unknown    Generate \`unknown\` instead of \`Record<string, never>\` for empty objects
  --default-non-nullable     Set to \`false\` to ignore default values when generating non-nullable types
  --properties-required-by-default
                             Treat schema objects as if \`required\` is set to all properties by default
  --generate-path-params     Generate path parameters for all paths where they are undefined by schema
  --array-length             Generate tuples using array minItems / maxItems
  --path-params-as-types     Convert paths to template literal types
  --alphabetize              Sort object keys alphabetically
  --exclude-deprecated       Exclude deprecated types
  --root-types               Export schemas types at root level
  --root-types-no-schema-prefix
                             Do not add "Schema" prefix to types at the root level (should only be used with --root-types)
  --root-types-keep-casing   Keep casing of root types (should only be used with --root-types)
  --make-paths-enum          Generate ApiPaths enum for all paths
  --read-write-markers       Generate $Read/$Write markers for readOnly/writeOnly properties
  --binary-as-blob           Set to \`false\` to type binary strings (format: binary, or contentMediaType without contentEncoding) as string instead of Blob
`;

const OUTPUT_FILE = "FILE";
const OUTPUT_STDOUT = "STDOUT";
const CWD = pathToFileURL(`${process.cwd()}/`);
// two characters or more, so that Windows drive letters stay paths
const URL_SCHEME = /^[a-z][a-z\d+.-]+:/i;
const REDOC_CONFIG_KEY = "x-openapi-ts";

const timeStart = performance.now();

const [, , ...args] = process.argv;
if (args.includes("--root-types-no-schema-prefix") && !args.includes("--root-types")) {
  // biome-ignore lint/suspicious/noConsole: this is a CLI
  console.warn("--root-types-no-schema-prefix has no effect without --root-types flag");
}
if (args.includes("--root-types-keep-casing") && !args.includes("--root-types")) {
  // biome-ignore lint/suspicious/noConsole: this is a CLI
  console.warn("--root-types-keep-casing has no effect without --root-types flag");
}
if (args.includes("--content-never")) {
  // biome-ignore lint/suspicious/noConsole: this is a CLI
  console.warn("--content-never has no effect");
}

const BOOLEAN_FLAGS = [
  "additionalProperties",
  "alphabetize",
  "arrayLength",
  "binaryAsBlob",
  "check",
  "conditionalEnums",
  "dedupeEnums",
  "defaultNonNullable",
  "emptyObjectsUnknown",
  "enum",
  "enumValues",
  "excludeDeprecated",
  "exportType",
  "generatePathParams",
  "help",
  "immutable",
  "makePathsEnum",
  "pathParamsAsTypes",
  "propertiesRequiredByDefault",
  "readWriteMarkers",
  "rootTypes",
  "rootTypesKeepCasing",
  "rootTypesNoSchemaPrefix",
];
const BOOLEAN_ALIASES = BOOLEAN_FLAGS.map((flag) => kebabCase(flag));

const flags = parser(args, {
  boolean: [...BOOLEAN_FLAGS, ...BOOLEAN_ALIASES],
  string: ["output", "redocly"],
  alias: {
    redocly: ["c"],
    exportType: ["t"],
    output: ["o"],
  },
});

const knownFlags = new Set([
  "_",
  "version",
  "output",
  "redocly",
  "o",
  "c",
  "t",
  // accepted so that existing scripts keep running
  "contentNever",
  "content-never",
  ...BOOLEAN_FLAGS,
  ...BOOLEAN_ALIASES,
]);
for (const flag of Object.keys(flags)) {
  if (!knownFlags.has(flag)) {
    errorAndExit(`Unknown option: ${flag}`);
  }
}

/**
 * Resolve a file path or URL. File paths are not URL references: `#`, `?` and `%` are ordinary characters.
 * @param {string} location - The file path or URL.
 * @param {URL} base - The file URL that relative paths start from.
 * @returns {URL} The resolved URL.
 */
function toURL(location, base = CWD) {
  if (URL_SCHEME.test(location)) {
    return new URL(location);
  }
  return pathToFileURL(path.resolve(fileURLToPath(new URL(".", base)), location));
}

/**
 * Write the generated types, or with `--check` compare them to the file and set a failing exit code if they differ.
 * @param {string} result - The generated types.
 * @param {URL} outFile - The output file.
 * @param {string} input - The schema name for the log.
 * @param {string} output - The output name for the log.
 */
function emit(result, outFile, input, output) {
  if (flags.check) {
    if (!fs.existsSync(outFile) || fs.readFileSync(outFile, "utf8") !== result) {
      error(`Generated types are not up-to-date: ${output}`);
      process.exitCode = 1;
    }
    return;
  }
  fs.mkdirSync(new URL(".", outFile), { recursive: true });
  fs.writeFileSync(outFile, result, "utf8");
  done(input, output, performance.now() - timeStart);
}

/**
 * @param {string | URL} schema
 * @param {@type import('@redocly/openapi-core').Config} config
 */
async function generateSchema(schema, config) {
  return `${COMMENT_HEADER}${astToString(await openapiTS(schema, config))}`;
}

/** pretty-format an error message and exit */
function errorAndExit(message) {
  error(message);
  process.exit(1);
}

function done(input, output, time) {
  // final console output
  // biome-ignore lint/suspicious/noConsole: this is a CLI
  console.log(
    `🚀 ${styleText("green", `${input} → ${styleText("bold", output)}`)} ${styleText("dim", `[${formatTime(time)}]`)}`,
  );
}

function findRedocConfigPath() {
  if (!flags.redocly) {
    return findConfig();
  }
  const explicitPath = path.resolve(flags.redocly);
  if (!fs.existsSync(explicitPath)) {
    return undefined;
  }
  const stat = fs.statSync(explicitPath);
  return stat.isDirectory() ? findConfig(explicitPath) : explicitPath;
}

async function main() {
  if ("help" in flags) {
    // biome-ignore lint/suspicious/noConsole: this is a CLI
    console.info(HELP);
    process.exit(0);
  }
  const packageJSON = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  if ("version" in flags) {
    // biome-ignore lint/suspicious/noConsole: this is a CLI
    console.info(`v${packageJSON.version}`);
    process.exit(0);
  }

  const outputType = flags.output ? OUTPUT_FILE : OUTPUT_STDOUT; // FILE or STDOU
  if (outputType !== OUTPUT_STDOUT) {
    // biome-ignore lint/suspicious/noConsole: this is a CLI
    console.info(`✨ ${styleText("bold", `openapi-typescript ${packageJSON.version}`)}`);
  }

  const input = flags._[0];

  const redocConfigPath = findRedocConfigPath();
  if (flags.redocly && !redocConfigPath) {
    errorAndExit(`Redocly config not found at: ${flags.redocly}`);
  }
  const redocly = redocConfigPath ? await loadConfig({ configPath: redocConfigPath }) : await createDefaultConfig();

  // handle Redoc APIs
  const hasRedoclyApis = Object.keys(redocly.resolvedConfig.apis ?? {}).length > 0;
  if (hasRedoclyApis) {
    if (input) {
      warn("APIs are specified both in Redocly Config and CLI argument. Only using Redocly config.");
    }
    await Promise.all(
      Object.entries(redocly.resolvedConfig.apis).map(async ([name, api]) => {
        let configRoot = CWD;

        const config = { ...flags, redocly: redocly.forAlias(name) };
        if (redocly.configPath) {
          // note: this will be absolute if --redoc is passed; otherwise, relative
          configRoot = toURL(redocly.configPath);
        }
        if (!api[REDOC_CONFIG_KEY]?.output) {
          errorAndExit(
            `API ${name} is missing an \`${REDOC_CONFIG_KEY}.output\` key. See https://ternaus.github.io/js-tools/cli#multiple-schemas.`,
          );
        }

        if (api[REDOC_CONFIG_KEY]) {
          for (const name of BOOLEAN_FLAGS) {
            if (typeof api[REDOC_CONFIG_KEY][name] === "boolean") {
              config[name] = api[REDOC_CONFIG_KEY][name];
            } else if (typeof api[REDOC_CONFIG_KEY][kebabCase(name)] === "boolean") {
              config[name] = api[REDOC_CONFIG_KEY][kebabCase(name)];
            }
          }
        }
        const result = await generateSchema(toURL(api.root, configRoot), config);

        const { output } = api[REDOC_CONFIG_KEY];
        emit(result, toURL(output, configRoot), name, output);
      }),
    );
  } else if (flags.check && outputType === OUTPUT_STDOUT) {
    errorAndExit("--check needs an output file to compare with: pass --output.");
  } else if (!input) {
    const result = await generateSchema(process.stdin, {
      ...flags,
      redocly,
      silent: outputType === OUTPUT_STDOUT,
    });
    if (outputType === OUTPUT_STDOUT) {
      // if stdout, (still) don’t log anything to console!
      process.stdout.write(result);
    } else {
      emit(result, toURL(flags.output), "stdin", flags.output);
    }
  } else {
    if (input.includes("*")) {
      errorAndExit("Globs are not supported. Use the `apis` keys in redocly.yaml for multiple schemas.");
    }
    const result = await generateSchema(toURL(input), {
      ...flags,
      redocly,
      silent: outputType === OUTPUT_STDOUT,
    });
    if (outputType === OUTPUT_STDOUT) {
      // if stdout, (still) don’t log anything to console!
      process.stdout.write(result);
    } else {
      emit(result, toURL(flags.output), input, flags.output);
    }
  }
}

main().catch((err) => errorAndExit(process.env.DEBUG ? err.stack : err.message));
