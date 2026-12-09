import ts from "@typescript/typescript6";
import { addJSDocComment, NEVER, oapiRef, QUESTION_TOKEN, tsModifiers, tsPropertyIndex } from "../lib/ts.js";
import { createRef } from "../lib/utils.js";
import type {
  OperationObject,
  ParameterObject,
  PathItemObject,
  ReferenceObject,
  TransformNodeOptions,
} from "../types.js";
import transformOperationObject, { injectOperationObject } from "./operation-object.js";
import { transformParametersArray } from "./parameters-array.js";

export type Method = "get" | "put" | "post" | "delete" | "options" | "head" | "patch" | "trace" | "query";

/**
 * Transform PathItem nodes (4.8.9)
 * @see https://spec.openapis.org/oas/v3.1.0#path-item-object
 */
export default function transformPathItemObject(pathItem: PathItemObject, options: TransformNodeOptions): ts.TypeNode {
  const type: ts.TypeElement[] = [];

  type.push(
    ...transformParametersArray(pathItem.parameters ?? [], {
      ...options,
      path: createRef([options.path, "parameters"]),
    }),
  );

  for (const method of ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as Method[]) {
    const operationObject = pathItem[method];
    if (!operationObject || isExcludedDeprecated(operationObject, options)) {
      type.push(
        ts.factory.createPropertySignature(
          tsModifiers({ readonly: options.ctx.immutable }),
          tsPropertyIndex(method),
          QUESTION_TOKEN,
          NEVER,
        ),
      );
      continue;
    }
    type.push(operationProperty(method, operationObject, createRef([options.path, method]), pathItem, options));
  }

  // QUERY (3.2) is emitted only when defined, so 3.0 and 3.1 output is unchanged
  if (pathItem.query && !isExcludedDeprecated(pathItem.query, options)) {
    type.push(operationProperty("query", pathItem.query, createRef([options.path, "query"]), pathItem, options));
  }

  // additionalOperations (3.2): methods keyed as they are sent
  const additional: ts.TypeElement[] = [];
  for (const [method, operationObject] of Object.entries(pathItem.additionalOperations ?? {})) {
    if (isExcludedDeprecated(operationObject, options)) {
      continue;
    }
    additional.push(
      operationProperty(
        method,
        operationObject,
        createRef([options.path, "additionalOperations", method]),
        pathItem,
        options,
      ),
    );
  }
  if (additional.length) {
    type.push(
      ts.factory.createPropertySignature(
        tsModifiers({ readonly: options.ctx.immutable }),
        tsPropertyIndex("additionalOperations"),
        undefined,
        ts.factory.createTypeLiteralNode(additional),
      ),
    );
  }

  return ts.factory.createTypeLiteralNode(type);
}

function isExcludedDeprecated(operationObject: OperationObject | ReferenceObject, options: TransformNodeOptions) {
  return (
    options.ctx.excludeDeprecated &&
    ("$ref" in operationObject ? options.ctx.resolve<OperationObject>(operationObject.$ref) : operationObject)
      ?.deprecated
  );
}

/** One operation of a path item as a property signature, folding path-level parameters into it. */
function operationProperty(
  method: string,
  operationObject: OperationObject | ReferenceObject,
  operationPath: string,
  pathItem: PathItemObject,
  options: TransformNodeOptions,
): ts.PropertySignature {
  // fold top-level PathItem parameters into method-level, with the latter overriding the former
  const keyedParameters: Record<string, ParameterObject | ReferenceObject> = {};
  if (!("$ref" in operationObject)) {
    // important: OperationObject parameters come last, and will override any conflicts with PathItem parameters
    for (const parameter of [...(pathItem.parameters ?? []), ...(operationObject.parameters ?? [])]) {
      const resolved = "$ref" in parameter ? options.ctx.resolve<ParameterObject>(parameter.$ref) : parameter;
      keyedParameters[`${resolved?.in}-${resolved?.name}`] = parameter;
    }
  }

  let operationType: ts.TypeNode;
  if ("$ref" in operationObject) {
    operationType = oapiRef(operationObject.$ref);
  }
  // if operationId exists, move into an `operations` export and pass the reference in here
  else if (operationObject.operationId) {
    // workaround for issue caused by redocly ref parsing: https://github.com/openapi-ts/openapi-typescript/issues/1542
    const operationId = operationObject.operationId.replace(HASH_RE, "/");
    operationType = oapiRef(createRef(["operations", operationId]));
    injectOperationObject(
      operationId,
      { ...operationObject, parameters: Object.values(keyedParameters) },
      { ...options, path: operationPath },
    );
  } else {
    operationType = ts.factory.createTypeLiteralNode(
      transformOperationObject(
        { ...operationObject, parameters: Object.values(keyedParameters) },
        { ...options, path: operationPath },
      ),
    );
  }
  const property = ts.factory.createPropertySignature(
    tsModifiers({ readonly: options.ctx.immutable }),
    tsPropertyIndex(method),
    undefined,
    operationType,
  );
  addJSDocComment(operationObject, property);
  return property;
}

const HASH_RE = /#/g;
