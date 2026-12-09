import { astToString } from "../../src/lib/ts.js";
import transformMediaTypeObject from "../../src/transform/media-type-object.js";
import { DEFAULT_CTX, type TestCase } from "../test-helpers.js";

const DEFAULT_OPTIONS = {
  path: "#/paths/~1events/get/responses/200/content/text~1event-stream",
  ctx: { ...DEFAULT_CTX },
};

describe("transformMediaTypeObject", () => {
  const tests: TestCase[] = [
    ["schema only", { given: { schema: { type: "string" } }, want: "string" }],
    ["no schema", { given: {}, want: "unknown" }],
    [
      "itemSchema is an array of items",
      {
        given: { itemSchema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] } },
        want: `{
    id: number;
}[]`,
      },
    ],
    [
      "itemSchema reference",
      {
        given: { itemSchema: { $ref: "#/components/schemas/Event" } },
        want: `components["schemas"]["Event"][]`,
      },
    ],
    [
      "itemSchema with a union keeps the parentheses",
      {
        given: { itemSchema: { oneOf: [{ type: "string" }, { type: "number" }] } },
        want: `(string | number)[]`,
      },
    ],
    [
      "schema describes the whole content and wins over itemSchema",
      {
        given: { schema: { type: "string" }, itemSchema: { type: "number" } },
        want: "string",
      },
    ],
    ["itemSchema false is an array of never", { given: { itemSchema: false }, want: "never[]" }],
    ["schema false wins over itemSchema", { given: { schema: false, itemSchema: { type: "string" } }, want: "never" }],
    [
      "itemSchema is readonly with immutable",
      {
        given: { itemSchema: { type: "string" } },
        want: "readonly string[]",
        options: { ...DEFAULT_OPTIONS, ctx: { ...DEFAULT_OPTIONS.ctx, immutable: true } },
      },
    ],
  ];

  for (const [testName, { given, want, options = DEFAULT_OPTIONS }] of tests) {
    test(testName, () => {
      expect(astToString(transformMediaTypeObject(given, options))).toBe(`${want}\n`);
    });
  }
});
