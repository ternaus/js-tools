import { performance } from "node:perf_hooks";
import ts from "@typescript/typescript6";
import * as changeCase from "change-case";
import { addJSDocComment, NEVER, QUESTION_TOKEN, tsModifiers, tsPropertyIndex } from "../lib/ts.js";
import { createRef, debug, getEntries } from "../lib/utils.js";
import type { ComponentsObject, GlobalContext, SchemaObject, TransformNodeOptions } from "../types.js";
import transformHeaderObject from "./header-object.js";
import transformMediaTypeObject from "./media-type-object.js";
import transformParameterObject from "./parameter-object.js";
import transformPathItemObject from "./path-item-object.js";
import transformRequestBodyObject from "./request-body-object.js";
import transformResponseObject from "./response-object.js";
import transformSchemaObject from "./schema-object.js";

/** Root aliases must not duplicate declarations already emitted by --enum. */
export function isEnumSchema(schema: unknown): boolean {
  return (
    typeof schema === "object" &&
    schema !== null &&
    !Array.isArray(schema) &&
    "enum" in schema &&
    Array.isArray(schema.enum) &&
    (!("type" in schema) || schema.type !== "object") &&
    !("properties" in schema) &&
    !("additionalProperties" in schema)
  );
}

type ComponentTransforms = keyof Omit<ComponentsObject, "examples" | "securitySchemes" | "links" | "callbacks">;

const transformers: Record<ComponentTransforms, (node: any, options: TransformNodeOptions) => ts.TypeNode> = {
  schemas: transformSchemaObject,
  responses: transformResponseObject,
  parameters: transformParameterObject,
  requestBodies: transformRequestBodyObject,
  headers: transformHeaderObject,
  pathItems: transformPathItemObject,
  mediaTypes: transformMediaTypeObject,
};

/**
 * Transform the ComponentsObject (4.8.7)
 * @see https://spec.openapis.org/oas/latest.html#components-object
 */
export default function transformComponentsObject(componentsObject: ComponentsObject, ctx: GlobalContext): ts.Node[] {
  const type: ts.TypeElement[] = [];
  const aliases: { section: ComponentTransforms; name: string }[] = [];
  for (const key of Object.keys(transformers) as ComponentTransforms[]) {
    // OpenAPI 3.2: emitted only when used, so 3.0 and 3.1 output stays unchanged
    if (key === "mediaTypes" && !componentsObject.mediaTypes) {
      continue;
    }
    const componentT = performance.now();

    const items: ts.TypeElement[] = [];
    if (componentsObject[key]) {
      for (const [name, item] of getEntries<SchemaObject>(componentsObject[key], ctx)) {
        let subType = transformers[key](item, {
          path: createRef(["components", key, name]),
          schema: item,
          ctx,
        });

        let hasQuestionToken = false;
        if (ctx.transform) {
          const result = ctx.transform(item, {
            path: createRef(["components", key, name]),
            schema: item,
            ctx,
          });
          if (result) {
            if ("schema" in result) {
              subType = result.schema;
              hasQuestionToken = result.questionToken;
            } else {
              subType = result;
            }
          }
        }

        const property = ts.factory.createPropertySignature(
          tsModifiers({ readonly: ctx.immutable }),
          tsPropertyIndex(name),
          hasQuestionToken ? QUESTION_TOKEN : undefined,
          subType,
        );
        addJSDocComment(item, property);
        items.push(property);

        if (ctx.rootTypes) {
          const shouldSkipEnumSchema = ctx.enum && key === "schemas" && isEnumSchema(item);

          if (!shouldSkipEnumSchema) {
            aliases.push({ section: key, name });
          }
        }
      }
    }
    type.push(
      ts.factory.createPropertySignature(
        undefined,
        tsPropertyIndex(key),
        undefined,
        items.length ? ts.factory.createTypeLiteralNode(items) : NEVER,
      ),
    );

    debug(`Transformed components → ${key}`, "ts", performance.now() - componentT);
  }

  return [ts.factory.createTypeLiteralNode(type), ...rootTypeAliases(aliases, ctx)];
}

/** Names an alias must not take: the generated declarations and the types they refer to. */
const RESERVED_ALIASES = (
  "paths webhooks components operations $defs ApiPaths " +
  "Blob Exclude Extract Omit Readonly ReadonlyArray Record " +
  "FlattenedDeepRequired WithRequired $Read $Write Readable Writable " +
  "any bigint boolean never null number object string symbol undefined unknown"
).split(" ");
const NON_IDENTIFIER_RE = /[^$\p{ID_Continue}]+/gu;
const IDENTIFIER_START_RE = /^[$_\p{ID_Start}]/u;

/**
 * Root-level aliases of the components. Built after all components, so that every `--enum` declaration is known.
 */
function rootTypeAliases(
  aliases: { section: ComponentTransforms; name: string }[],
  ctx: GlobalContext,
): ts.TypeAliasDeclaration[] {
  const used = new Set(RESERVED_ALIASES);
  for (const node of ctx.injectFooter) {
    if (ts.isEnumDeclaration(node)) {
      used.add(node.name.text);
    }
  }
  return aliases.map(({ section, name }) => {
    const prefix = changeCase.pascalCase(singularizeComponentKey(section));
    const keepName = ctx.rootTypesKeepCasing && section === "schemas";
    const componentName = (keepName ? name : changeCase.pascalCase(name)).replace(NON_IDENTIFIER_RE, "_");
    // the prefix stays where the name alone is not an identifier
    const noPrefix = ctx.rootTypesNoSchemaPrefix && section === "schemas" && IDENTIFIER_START_RE.test(componentName);
    const base = noPrefix ? componentName : `${prefix}${componentName}`;
    let aliasName = base;
    for (let suffix = 2; used.has(aliasName); suffix++) {
      aliasName = `${base}_${suffix}`;
    }
    used.add(aliasName);
    return ts.factory.createTypeAliasDeclaration(
      tsModifiers({ export: true }),
      aliasName,
      undefined,
      ts.factory.createTypeReferenceNode(`components['${section}']['${name.replace(QUOTE_OR_BACKSLASH_RE, "\\$&")}']`),
    );
  });
}

const QUOTE_OR_BACKSLASH_RE = /['\\]/g;

export function singularizeComponentKey(
  key:
    | `x-${string}`
    | "schemas"
    | "responses"
    | "parameters"
    | "requestBodies"
    | "headers"
    | "pathItems"
    | "mediaTypes",
): string {
  switch (key) {
    case "requestBodies":
      return "requestBody";
    default:
      return key.slice(0, -1);
  }
}
