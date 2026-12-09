import type ts from "@typescript/typescript6";
import { UNKNOWN } from "../lib/ts.js";
import type { MediaTypeObject, ReferenceObject, TransformNodeOptions } from "../types.js";
import transformSchemaObject from "./schema-object.js";

/**
 * Transform MediaTypeObject nodes (4.8.14)
 * @see https://spec.openapis.org/oas/v3.1.0#media-type-object
 */
export default function transformMediaTypeObject(
  mediaTypeObject: MediaTypeObject | ReferenceObject,
  options: TransformNodeOptions,
): ts.TypeNode {
  if ("$ref" in mediaTypeObject) {
    return transformSchemaObject(mediaTypeObject, options);
  }
  if (mediaTypeObject.schema !== undefined) {
    return transformSchemaObject(mediaTypeObject.schema, options);
  }
  // OpenAPI 3.2: a sequential media type (text/event-stream, application/jsonl, ...) is an ordered array of items
  if (mediaTypeObject.itemSchema !== undefined) {
    return transformSchemaObject({ type: "array", items: mediaTypeObject.itemSchema }, options);
  }
  return UNKNOWN;
}
