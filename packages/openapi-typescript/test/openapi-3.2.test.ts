import { describe, expect, test } from "vitest";
import openapiTS, { astToString } from "../src/index.js";
import type { OpenAPI3 } from "../src/types.js";

const OK = { 200: { description: "OK", content: { "application/json": { schema: { type: "string" } } } } };

function document(openapi: string, pathItem: Record<string, unknown>): OpenAPI3 {
  return { openapi, info: { title: "t", version: "1" }, paths: { "/search": pathItem } } as OpenAPI3;
}

async function generate(doc: OpenAPI3): Promise<string> {
  return astToString(await openapiTS(doc));
}

describe("OpenAPI 3.2", () => {
  test.each(["3.2.0", "3.2.1"])("accepts openapi %s", async (version) => {
    await expect(generate(document(version, { get: { responses: OK } }))).resolves.toContain("get: {");
  });

  test("generates the QUERY operation of a path item", async () => {
    const output = await generate(document("3.2.0", { query: { operationId: "search", responses: OK } }));
    expect(output).toContain('query: operations["search"];');
    expect(output).toMatch(/operations \{\s*search: \{/);
  });

  test("generates an inline QUERY operation without an operationId", async () => {
    const output = await generate(
      document("3.2.0", {
        query: {
          requestBody: {
            content: { "application/json": { schema: { type: "object", properties: { q: { type: "string" } } } } },
          },
          responses: OK,
        },
      }),
    );
    expect(output).toMatch(/query: \{\s*parameters:/);
    expect(output).toMatch(/q\?: string;/);
  });

  test("generates additionalOperations keyed by the method as written", async () => {
    const output = await generate(
      document("3.2.0", {
        additionalOperations: {
          PURGE: { operationId: "purge", responses: OK },
          Link: { responses: OK },
        },
      }),
    );
    expect(output).toMatch(/additionalOperations: \{\s*PURGE: operations\["purge"\];\s*Link: \{/);
  });

  test("checks the path parameters of QUERY and additional operations", async () => {
    const pathItem = (operation: Record<string, unknown>) =>
      ({ openapi: "3.2.0", info: { title: "t", version: "1" }, paths: { "/s/{id}": operation } }) as OpenAPI3;
    await expect(generate(pathItem({ query: { responses: OK } }))).rejects.toThrowError(
      "does not define the path parameter `{id}`",
    );
    await expect(generate(pathItem({ additionalOperations: { PURGE: { responses: OK } } }))).rejects.toThrowError(
      "does not define the path parameter `{id}`",
    );
    const parameters = [{ name: "id", in: "path", required: true, schema: { type: "string" } }];
    await expect(
      generate(
        pathItem({
          query: { parameters, responses: OK },
          additionalOperations: { PURGE: { parameters, responses: OK } },
        }),
      ),
    ).resolves.toContain("PURGE:");
  });

  test("lists QUERY and additional operations in the ApiPaths enum", async () => {
    const doc = {
      ...document("3.2.0", {
        query: { operationId: "search", responses: OK },
        additionalOperations: { PURGE: { operationId: "purge", responses: OK } },
      }),
    } as OpenAPI3;
    const output = astToString(await openapiTS(doc, { makePathsEnum: true }));
    expect(output).toMatch(/enum ApiPaths \{[^}]*search = "\/search"[^}]*purge = "\/search"/s);
  });

  test("rejects query and additionalOperations in a 3.1 document", async () => {
    await expect(generate(document("3.1.0", { query: { responses: OK } }))).rejects.toThrowError(
      "Property `query` is not expected here",
    );
    await expect(
      generate(document("3.1.0", { additionalOperations: { PURGE: { responses: OK } } })),
    ).rejects.toThrowError("Property `additionalOperations` is not expected here");
  });

  test("leaves 3.1 output without query or additionalOperations", async () => {
    const output = await generate(document("3.1.0", { get: { responses: OK } }));
    expect(output).not.toContain("query: {");
    expect(output).not.toContain("additionalOperations");
  });
});
