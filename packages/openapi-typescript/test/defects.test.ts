import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execa } from "execa";
import openapiTS, { astToString } from "../src/index.js";
import type { OpenAPITSOptions } from "../src/types.js";

const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url));

async function generate(schemas: Record<string, unknown>, options: OpenAPITSOptions = {}, paths = {}) {
  const document = { openapi: "3.1.0", info: { title: "t", version: "1" }, paths, components: { schemas } };
  return astToString(await openapiTS(document as never, { silent: true, ...options }));
}

/** Run the CLI in a temporary directory whose name has URL delimiters. */
async function inDirectory(
  files: Record<string, unknown>,
  run: (exec: (...args: string[]) => ReturnType<typeof execa>, directory: string) => Promise<void>,
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "openapi #% "));
  try {
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(directory, name), JSON.stringify(content));
    }
    await run((...args) => execa(cli, args, { cwd: directory, input: "", reject: false }), directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

const spec = { openapi: "3.1.0", info: { title: "t", version: "1" }, paths: {} };

describe("CLI", () => {
  test("handles # in the working directory and file names", async () => {
    await inDirectory({ "c#1.json": spec }, async (exec, directory) => {
      const result = await exec("c#1.json", "-o", "o#1.ts");
      expect(result.exitCode).toBe(0);
      expect(fs.existsSync(path.join(directory, "o#1.ts"))).toBe(true);
    });
  });

  test("reads a Redocly config below a directory with #", async () => {
    const config = { apis: { main: { root: "a#.json", "x-openapi-ts": { output: "out#.ts" } } } };
    await inDirectory({ "a#.json": spec, "redocly.yaml": config }, async (exec, directory) => {
      const result = await exec("--redocly", "redocly.yaml");
      expect(result.exitCode).toBe(0);
      expect(fs.existsSync(path.join(directory, "out#.ts"))).toBe(true);
    });
  });

  test("the Node API resolves $refs inside a cwd with #", async () => {
    await inDirectory({}, async (_exec, directory) => {
      fs.writeFileSync(path.join(directory, "s.json"), JSON.stringify({ type: "string" }));
      const document = { ...spec, components: { schemas: { A: { $ref: "s.json" } } } };
      const output = astToString(await openapiTS(document as never, { silent: true, cwd: directory }));
      expect(output).toMatch(/: string;/);
    });
  });

  test("--check fails when a later API is stale", async () => {
    const api = (name: string) => ({ root: "spec.json", "x-openapi-ts": { output: `${name}.ts` } });
    const config = { apis: { fresh: api("fresh"), stale: api("stale") } };
    await inDirectory({ "spec.json": spec, "redocly.yaml": config }, async (exec, directory) => {
      await exec("--redocly", "redocly.yaml");
      expect((await exec("--redocly", "redocly.yaml", "--check")).exitCode).toBe(0);
      fs.appendFileSync(path.join(directory, "stale.ts"), "// edited");
      const result = await exec("--redocly", "redocly.yaml", "--check");
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("stale.ts");
    });
  });

  test("--check needs an output file", async () => {
    await inDirectory({ "spec.json": spec }, async (exec) => {
      const result = await exec("spec.json", "--check");
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("--output");
    });
  });

  test("reports a missing input without a stack trace", async () => {
    await inDirectory({}, async (exec) => {
      const result = await exec("missing.json");
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("ENOENT");
      expect(result.stderr).not.toMatch(/^\s+at /m);
    });
  });

  test("warns that --content-never does nothing and documents --generate-path-params", async () => {
    await inDirectory({ "spec.json": spec }, async (exec) => {
      const result = await exec("--content-never", "spec.json", "-o", "types.ts");
      expect(result.exitCode).toBe(0);
      expect(result.stderr).toContain("--content-never has no effect");
      expect((await exec("--help")).stdout).toContain("--generate-path-params");
    });
  });
});

test("applies defaults to schemas whose names contain request keywords", async () => {
  const schema = { type: "object", properties: { a: { type: "string", default: "x" } } };
  const output = await generate({ SearchParameters: schema, requestBodyLog: schema, parameters: schema });
  expect(output.match(/ {12}a: string;/g)).toHaveLength(3);
});

test("keeps request body and parameter defaults optional", async () => {
  const schema = { type: "object", properties: { a: { type: "string", default: "x" } } };
  const output = await generate(
    {},
    {},
    {
      "/a": {
        post: {
          requestBody: { content: { "application/json": { schema } } },
          responses: { 200: { description: "ok", content: { "application/json": { schema } } } },
        },
      },
    },
  );
  expect(output.match(/a\?: string;/g)).toHaveLength(1);
});

test("gives colliding --enum and --enum-values declarations distinct names", async () => {
  const schemas = { "foo-bar": { type: "string", enum: ["a"] }, FooBar: { type: "string", enum: ["b"] } };
  const enums = await generate(schemas, { enum: true });
  expect(enums).toContain("export enum FooBar {");
  expect(enums).toContain("export enum FooBar_2 {");
  expect(enums).toContain("FooBar: FooBar_2;");

  const values = await generate({ "foo-bar": schemas["foo-bar"], fooBar: schemas.FooBar }, { enumValues: true });
  expect(values).toContain("export const fooBarValues:");
  expect(values).toContain("export const fooBarValues_2:");
});

test("emits valid, distinct root type names", async () => {
  const output = await generate(
    { foo: { type: "string" }, Foo: { type: "number" }, "1abc": { type: "string" } },
    { rootTypes: true, rootTypesNoSchemaPrefix: true },
  );
  expect(output).toContain("export type Foo = components['schemas']['foo'];");
  expect(output).toContain("export type Foo_2 = components['schemas']['Foo'];");
  expect(output).toContain("export type Schema1abc = components['schemas']['1abc'];");

  const kept = await generate(
    { "a-b": { type: "string" }, string: { type: "number" }, Blob: { type: "number" } },
    { rootTypes: true, rootTypesNoSchemaPrefix: true, rootTypesKeepCasing: true },
  );
  expect(kept).toContain("export type a_b = components['schemas']['a-b'];");
  expect(kept).toContain("export type string_2 = ");
  expect(kept).toContain("export type Blob_2 = ");
});

test("prefixes enum names that start with a digit", async () => {
  const output = await generate({ "9lives": { type: "string", enum: ["x"] } }, { enum: true });
  expect(output).toContain("export enum Value9lives {");
});

test("declares an inherited discriminator property once", async () => {
  const output = await generate({
    Base: {
      type: "object",
      discriminator: { propertyName: "kind", mapping: { c: "#/components/schemas/C" } },
      properties: { kind: { type: "string" } },
      required: ["kind"],
    },
    C: { allOf: [{ $ref: "#/components/schemas/Base" }, { type: "object", properties: { x: { type: "string" } } }] },
    W: { required: ["kind", "x"], allOf: [{ $ref: "#/components/schemas/C" }] },
    V: { properties: { kind: { const: "v" } }, allOf: [{ $ref: "#/components/schemas/C" }] },
  });
  expect(output).not.toContain("kind: unknown");
  expect(output).toContain('kind: "W";');
  expect(output).not.toContain('kind: "V";');
});

test.each(["parameters", "requestBody"])("applies response defaults below names like %s", async (name) => {
  const schema = { type: "object", properties: { a: { type: "string", default: "x" } } };
  const operation = { responses: { 200: { description: "ok", content: { "application/json": { schema } } } } };
  const document = {
    openapi: "3.2.0",
    info: { title: "t", version: "1" },
    paths: { [`/${name}`]: { get: operation, additionalOperations: { [name]: operation } } },
    webhooks: { [name]: { get: operation } },
    components: { pathItems: { [name]: { get: operation } }, responses: { [name]: operation.responses[200] } },
  };
  const output = astToString(await openapiTS(document as never, { silent: true }));
  expect(output).toContain("a: string;");
  expect(output).not.toContain("a?: string;");
});

test("keeps root type names that are reserved words compilable", async () => {
  const words = ["class", "default", "void", "await", "yield", "interface"];
  const output = await generate(Object.fromEntries(words.map((word) => [word, { type: "string" }])), {
    rootTypes: true,
    rootTypesNoSchemaPrefix: true,
    rootTypesKeepCasing: true,
  });
  for (const word of words) {
    expect(output).toContain(`export type ${word}_2 = components['schemas']['${word}'];`);
  }
});

test("does not give --enum declarations the names of generated helpers", async () => {
  const names = ["WithRequired", "FlattenedDeepRequired", "ReadonlyArray", "Record"];
  const schemas = Object.fromEntries(names.map((name) => [name, { type: "string", enum: ["a"] }]));
  const output = await generate(schemas, { enum: true });
  for (const name of names) {
    expect(output).toContain(`export enum ${name}_2 {`);
  }
});

test.each([false, true])("resolves $refs inside a directory URL cwd (trailing slash: %s)", async (slash) => {
  await inDirectory({ "s.json": { type: "string" } }, async (_exec, directory) => {
    const document = { ...spec, components: { schemas: { A: { $ref: "s.json" } } } };
    const cwd = pathToFileURL(slash ? `${directory}/` : directory);
    const output = astToString(await openapiTS(document as never, { silent: true, cwd }));
    expect(output).toMatch(/: string;/);
  });
});
