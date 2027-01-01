import ts from "@typescript/typescript6";
import { parseRef } from "../lib/ref.js";
import {
  addJSDocComment,
  BLOB,
  BOOLEAN,
  NEVER,
  NULL,
  NUMBER,
  oapiRef,
  QUESTION_TOKEN,
  STRING,
  tsArrayLiteralExpression,
  tsEnum,
  tsIntersection,
  tsIsPrimitive,
  tsLiteral,
  tsModifiers,
  tsNullable,
  tsOmit,
  tsPropertyIndex,
  tsRecord,
  tsUnion,
  tsWithRequired,
  UNDEFINED,
  UNKNOWN,
} from "../lib/ts.js";
import {
  createDiscriminatorProperty,
  createRef,
  declareUnique,
  getDiscriminatorEnumReference,
  getEntries,
  isRequestPath,
} from "../lib/utils.js";
import type { ReferenceObject, SchemaObject, TransformNodeOptions } from "../types.js";

/**
 * Transform SchemaObject nodes (4.8.24)
 * @see https://spec.openapis.org/oas/v3.1.0#schema-object
 */
export default function transformSchemaObject(
  schemaObject: SchemaObject | ReferenceObject,
  options: TransformNodeOptions,
  fromAdditionalProperties = false,
): ts.TypeNode {
  const type = transformSchemaObjectWithComposition(schemaObject, options, fromAdditionalProperties);
  if (typeof options.ctx.postTransform === "function") {
    const postTransformResult = options.ctx.postTransform(type, options);
    if (postTransformResult) {
      return postTransformResult;
    }
  }
  return type;
}

/**
 * Transform SchemaObjects
 */
export function transformSchemaObjectWithComposition(
  schemaObject: SchemaObject | ReferenceObject,
  options: TransformNodeOptions,
  fromAdditionalProperties = false,
): ts.TypeNode {
  /**
   * Unexpected types & edge cases
   */

  // missing/falsy type returns `never`
  if (!schemaObject) {
    return NEVER;
  }
  // `true` returns `unknown` (this exists, but is untyped)
  if ((schemaObject as unknown) === true) {
    return UNKNOWN;
  }
  // for any other unexpected type, throw error
  if (Array.isArray(schemaObject) || typeof schemaObject !== "object") {
    throw new Error(
      `Expected SchemaObject, received ${Array.isArray(schemaObject) ? "Array" : typeof schemaObject} at ${options.path}`,
    );
  }

  /**
   * ReferenceObject
   */
  if ("$ref" in schemaObject) {
    return oapiRef(schemaObject.$ref);
  }

  /**
   * const (valid for any type)
   */
  if (schemaObject.const !== null && schemaObject.const !== undefined) {
    return tsLiteral(schemaObject.const);
  }

  /**
   * enum (non-objects)
   * note: enum is valid for any type, but for objects, handle in oneOf below
   */
  if (
    Array.isArray(schemaObject.enum) &&
    (!("type" in schemaObject) || schemaObject.type !== "object") &&
    !("properties" in schemaObject)
  ) {
    const hasAdditionalProperties = "additionalProperties" in schemaObject && !!schemaObject.additionalProperties;

    if (!hasAdditionalProperties || (schemaObject.type === "string" && hasAdditionalProperties)) {
      // hoist enum to top level if string/number enum and option is enabled
      if (shouldTransformToTsEnum(options, schemaObject)) {
        let enumName = parseRef(options.path ?? "").pointer.join("/");
        // allow #/components/schemas to have simpler names
        enumName = enumName.replace("components/schemas", "");
        const metadata = schemaObject.enum.map((_, i) => ({
          name: schemaObject["x-enum-varnames"]?.[i] ?? schemaObject["x-enumNames"]?.[i],
          description: schemaObject["x-enum-descriptions"]?.[i] ?? schemaObject["x-enumDescriptions"]?.[i],
        }));

        // enums can contain null values, but dont want to output them
        let hasNull = false;
        const validSchemaEnums = schemaObject.enum.filter((enumValue) => {
          if (enumValue === null) {
            hasNull = true;
            return false;
          }

          return true;
        });
        const declaration = tsEnum(enumName, validSchemaEnums as (string | number)[], metadata, {
          shouldCache: options.ctx.dedupeEnums,
          export: true,
          // readonly: TS enum do not support the readonly modifier
        });
        const enumType = declareUnique(
          options.ctx.injectFooter,
          declaration,
          declaration,
          JSON.stringify([validSchemaEnums, metadata]),
        );
        const ref = ts.factory.createTypeReferenceNode(enumType.name);

        const finalType: ts.TypeNode = hasNull ? tsUnion([ref, NULL]) : ref;

        return applyAdditionalPropertiesToEnum(hasAdditionalProperties, finalType, schemaObject);
      }

      const enumType = schemaObject.enum.map(tsLiteral);
      if ((Array.isArray(schemaObject.type) && schemaObject.type.includes("null")) || schemaObject.nullable) {
        enumType.push(NULL);
      }

      const unionType = applyAdditionalPropertiesToEnum(hasAdditionalProperties, tsUnion(enumType), schemaObject);

      // hoist array with valid enum values to top level if string/number enum and option is enabled
      if (options.ctx.enumValues && schemaObject.enum.every((v) => typeof v === "string" || typeof v === "number")) {
        const parsed = parseRef(options.path ?? "");
        let enumValuesVariableName = parsed.pointer.join("/");
        // allow #/components/schemas to have simpler names
        enumValuesVariableName = enumValuesVariableName.replace("components/schemas", "");
        enumValuesVariableName = `${enumValuesVariableName}Values`;

        // build a ref path for the type that ignores union indices (anyOf/oneOf) so
        // type references remain stable even when names include union positions
        const cleanedPointer: string[] = [];
        // Track ALL properties after a oneOf/anyOf that need Extract<> narrowing.
        // We apply Extract<> before EVERY property access after a union index because:
        // - When the property exists on ALL variants, Extract<> is a no-op (returns same type)
        // - When the property only exists on SOME variants, it correctly narrows the union
        // - When both variants have same property name but different inner schemas,
        //   we still narrow at each level to handle nested unions correctly
        // This robust approach handles both simple and complex union structures.
        const extractProperties: string[] = [];
        for (let i = 0; i < parsed.pointer.length; i++) {
          // Example: #/paths/analytics/data/get/responses/400/content/application/json/anyOf/0/message
          const segment = parsed.pointer[i];
          if ((segment === "anyOf" || segment === "oneOf") && i < parsed.pointer.length - 1) {
            const next = parsed.pointer[i + 1];
            if (/^\d+$/.test(next)) {
              // If we encounter something like "anyOf/0", we want to skip that part of the path
              i++;
              // Collect ALL remaining segments after the union index.
              // Each one will be wrapped with Extract<> to safely narrow the type
              // at each level, handling both top-level and nested union variants.
              const remainingSegments = parsed.pointer.slice(i + 1);
              for (const seg of remainingSegments) {
                // Skip union keywords and indices, only add actual property names
                if (seg !== "anyOf" && seg !== "oneOf" && !/^\d+$/.test(seg)) {
                  extractProperties.push(seg);
                }
              }
              continue;
            }
          }
          cleanedPointer.push(segment);
        }
        const cleanedRefPath = createRef(cleanedPointer);

        const enumValuesArray = tsArrayLiteralExpression(
          enumValuesVariableName,
          // If fromAdditionalProperties is true we are dealing with a record type and we should append [string] to the generated type
          fromAdditionalProperties
            ? ts.factory.createIndexedAccessTypeNode(
                oapiRef(cleanedRefPath, undefined, { deep: true, extractProperties }),
                ts.factory.createTypeReferenceNode(ts.factory.createIdentifier("string")),
              )
            : oapiRef(cleanedRefPath, undefined, { deep: true, extractProperties }),
          schemaObject.enum as (string | number)[],
          {
            export: true,
            readonly: true,
            injectFooter: options.ctx.injectFooter,
          },
        );

        declareUnique(
          options.ctx.injectFooter,
          enumValuesArray,
          enumValuesArray.declarationList.declarations[0],
          JSON.stringify([cleanedRefPath, extractProperties, fromAdditionalProperties, schemaObject.enum]),
        );
      }

      return unionType;
    }
  }

  /**
   * Object + composition (anyOf/allOf/oneOf) types
   */

  /** Collect oneOf/anyOf */
  function collectUnionCompositions(items: (SchemaObject | ReferenceObject)[], unionKey: "anyOf" | "oneOf") {
    const output: ts.TypeNode[] = [];
    for (const [index, item] of items.entries()) {
      output.push(
        transformSchemaObject(item, {
          ...options,
          // include index in path so generated names from nested enums/enumValues are unique
          path: createRef([options.path, unionKey, String(index)]),
        }),
      );
    }

    return output;
  }

  /** `{type: "object"}`, optionally with an empty `properties` and annotations, adds no constraint to an allOf. */
  function isUnconstrainedObject(item: SchemaObject | ReferenceObject): boolean {
    if ("$ref" in item || item.type !== "object") {
      return false;
    }
    const { type: _type, properties, ...rest } = item;
    return (
      Object.keys(rest).every((key) => ANNOTATION_KEYS.has(key)) &&
      (!properties || Object.keys(properties).length === 0)
    );
  }

  /** Collect allOf with Omit<> for discriminators */
  function collectAllOfCompositions(items: (SchemaObject | ReferenceObject)[], required?: string[]): ts.TypeNode[] {
    const output: ts.TypeNode[] = [];
    const hasObjectConstraint = items.some((item) => {
      const schema = "$ref" in item ? options.ctx.resolve<SchemaObject>(item.$ref) : item;
      return schema?.type === "object" && !schema.nullable && !isUnconstrainedObject(item);
    });
    for (const item of items) {
      if (hasObjectConstraint && isUnconstrainedObject(item)) {
        continue;
      }
      let itemType: ts.TypeNode;
      // if this is a $ref, use WithRequired<X, Y> if parent specifies required properties
      // (but only for valid keys)
      if ("$ref" in item) {
        const resolved = options.ctx.resolve<SchemaObject>(item.$ref);
        const recursiveOneOf = resolved?.oneOf?.some(
          (alternative) => "$ref" in alternative && alternative.$ref === options.path,
        );
        const recursiveAnyOf = resolved?.anyOf?.some(
          (alternative) => "$ref" in alternative && alternative.$ref === options.path,
        );
        if (resolved && (recursiveOneOf || recursiveAnyOf)) {
          // Preserve independent compositions while removing the inheritance cycle.
          const parent = { ...resolved };
          if (recursiveOneOf) {
            delete parent.oneOf;
          }
          if (recursiveAnyOf) {
            delete parent.anyOf;
          }
          itemType = transformSchemaObject(parent, { ...options, path: item.$ref });
        } else {
          itemType = transformSchemaObject(item, options);
        }

        if (resolved && typeof resolved === "object" && "properties" in resolved) {
          const validRequired = (required ?? []).filter((key) => !!resolved.properties?.[key]);
          if (validRequired.length) {
            itemType = tsWithRequired(itemType, validRequired, options.ctx.injectFooter);
          }
        }
      }
      // otherwise, if this is a schema object, combine parent `required[]` with its own, if any
      else {
        const itemRequired = (required ?? []).filter((key) => "properties" in item && !!item.properties?.[key]);
        if (typeof item === "object" && Array.isArray(item.required)) {
          itemRequired.push(...item.required);
        }
        itemType = transformSchemaObject({ ...item, required: itemRequired }, options);
      }

      const discriminator =
        ("$ref" in item && options.ctx.discriminators.objects[item.$ref]) || (item as any).discriminator;
      const hasDiscriminator =
        options.ctx.discriminators.objects[options.path ?? ""] ||
        options.ctx.discriminators.refsHandled.includes(options.path ?? "");
      if (discriminator && hasDiscriminator) {
        output.push(tsOmit(itemType, [discriminator.propertyName]));
      } else {
        output.push(itemType);
      }
    }
    return output;
  }

  // compile final type
  let finalType: ts.TypeNode | undefined;

  // core + allOf: intersect
  const coreObjectType = transformSchemaObjectCore(schemaObject, options);
  const allOfType = collectAllOfCompositions(schemaObject.allOf ?? [], schemaObject.required);
  if (coreObjectType || allOfType.length) {
    const allOf: ts.TypeNode | undefined = allOfType.length ? tsIntersection(allOfType) : undefined;
    finalType = tsIntersection([...(coreObjectType ? [coreObjectType] : []), ...(allOf ? [allOf] : [])]);
  }
  // anyOf: union
  // (note: this may seem counterintuitive, but as TypeScript’s unions are not true XORs, they mimic behavior closer to anyOf than oneOf)
  const anyOfType = collectUnionCompositions(schemaObject.anyOf ?? [], "anyOf");
  if (anyOfType.length) {
    finalType = tsIntersection([...(finalType ? [finalType] : []), tsUnion(anyOfType)]);
  }
  // oneOf: union (within intersection with other types, if any)
  const oneOfType = collectUnionCompositions(
    schemaObject.oneOf ||
      ("type" in schemaObject &&
        schemaObject.type === "object" &&
        (schemaObject.enum as (SchemaObject | ReferenceObject)[])) ||
      [],
    "oneOf",
  );
  if (oneOfType.length) {
    // note: oneOf is the only type that may include primitives
    if (oneOfType.every(tsIsPrimitive)) {
      finalType = tsUnion([...(finalType ? [finalType] : []), ...oneOfType]);
    } else {
      finalType = tsIntersection([...(finalType ? [finalType] : []), tsUnion(oneOfType)]);
    }
  }

  // When no final type can be generated, fall back to unknown type (or related variants)
  if (!finalType) {
    if ("type" in schemaObject) {
      finalType = tsRecord(STRING, options.ctx.emptyObjectsUnknown ? UNKNOWN : NEVER);
    } else {
      finalType = UNKNOWN;
    }
  }

  if (finalType !== UNKNOWN && schemaObject.nullable) {
    finalType = tsNullable([finalType]);
  }

  return finalType;
}

/**
 * Check if the given OAPI enum should be transformed to a TypeScript enum
 */
function shouldTransformToTsEnum(options: TransformNodeOptions, schemaObject: SchemaObject): boolean {
  // Enum conversion not enabled or no enum present
  if (!options.ctx.enum || !schemaObject.enum) {
    return false;
  }

  // Enum must have string, number or null values
  if (!schemaObject.enum.every((v) => ["string", "number", null].includes(typeof v))) {
    return false;
  }

  // If conditionalEnums is enabled, only convert if x-enum-* metadata is present
  if (options.ctx.conditionalEnums) {
    const hasEnumMetadata =
      Array.isArray(schemaObject["x-enum-varnames"]) ||
      Array.isArray(schemaObject["x-enumNames"]) ||
      Array.isArray(schemaObject["x-enum-descriptions"]) ||
      Array.isArray(schemaObject["x-enumDescriptions"]);
    if (!hasEnumMetadata) {
      return false;
    }
  }

  return true;
}

/**
 * Handle SchemaObject minus composition (anyOf/allOf/oneOf)
 */
function transformSchemaObjectCore(schemaObject: SchemaObject, options: TransformNodeOptions): ts.TypeNode | undefined {
  if ("type" in schemaObject && schemaObject.type) {
    if (typeof options.ctx.transform === "function") {
      const result = options.ctx.transform(schemaObject, options);
      if (result && typeof result === "object") {
        if ("schema" in result) {
          if (result.questionToken) {
            return ts.factory.createUnionTypeNode([result.schema, UNDEFINED]);
          } else {
            return result.schema;
          }
        } else {
          return result;
        }
      }
    }

    // primitives
    // type: null
    if (schemaObject.type === "null") {
      return NULL;
    }
    // type: string
    if (schemaObject.type === "string") {
      return options.ctx.binaryAsBlob && isRawBinary(schemaObject) ? BLOB : STRING;
    }
    // type: number / type: integer
    if (schemaObject.type === "number" || schemaObject.type === "integer") {
      return NUMBER;
    }
    // type: boolean
    if (schemaObject.type === "boolean") {
      return BOOLEAN;
    }

    if (schemaObject.type === "array") {
      const min = typeof schemaObject.minItems === "number" && schemaObject.minItems >= 0 ? schemaObject.minItems : 0;
      const max =
        typeof schemaObject.maxItems === "number" && schemaObject.maxItems >= 0 ? schemaObject.maxItems : undefined;
      if (max !== undefined && min > max) {
        return NEVER;
      }

      if (schemaObject.prefixItems || Array.isArray(schemaObject.items)) {
        const prefixItems = schemaObject.prefixItems ?? (schemaObject.items as (SchemaObject | ReferenceObject)[]);
        if (!schemaObject.prefixItems) {
          return tupleType(
            prefixItems.map((item) => transformSchemaObject(item, options)),
            options.ctx.immutable,
          );
        }
        const elements = prefixItems.slice(0, max).map((item, index) => {
          const type = transformSchemaObject(item, options);
          return index < min ? type : ts.factory.createOptionalTypeNode(type);
        });
        const tail =
          schemaObject.items === undefined
            ? UNKNOWN
            : transformSchemaObject(schemaObject.items as SchemaObject, options);
        if (tail === NEVER && min > elements.length) {
          return NEVER;
        }
        if (tail !== NEVER && (max === undefined || max > elements.length)) {
          const boundedMax = options.ctx.arrayLength && max !== undefined && max < 30 ? max : undefined;
          const requiredLength = min < 30 ? min : elements.length;
          for (let index = elements.length; index < (boundedMax ?? requiredLength); index++) {
            elements.push(index < min ? tail : ts.factory.createOptionalTypeNode(tail));
          }
          if (boundedMax === undefined) {
            elements.push(ts.factory.createRestTypeNode(ts.factory.createArrayTypeNode(tail)));
          }
        }
        return tupleType(elements, options.ctx.immutable);
      }

      const itemType =
        schemaObject.items === undefined ? UNKNOWN : transformSchemaObject(schemaObject.items as SchemaObject, options);
      const estimateCodeSize = max === undefined ? min : (max * (max + 1) - min * (min - 1)) / 2;
      if (options.ctx.arrayLength && (min !== 0 || max !== undefined) && estimateCodeSize < 30) {
        if (max !== undefined) {
          const members: ts.TypeNode[] = [];
          for (let length = min; length <= max; length++) {
            members.push(
              tupleType(
                Array.from({ length }, () => itemType),
                options.ctx.immutable,
              ),
            );
          }
          return tsUnion(members);
        }
        return tupleType(
          [
            ...Array.from({ length: min }, () => itemType),
            ts.factory.createRestTypeNode(ts.factory.createArrayTypeNode(itemType)),
          ],
          options.ctx.immutable,
        );
      }

      const array = ts.factory.createArrayTypeNode(itemType);
      return options.ctx.immutable ? ts.factory.createTypeOperatorNode(ts.SyntaxKind.ReadonlyKeyword, array) : array;
    }

    if (Array.isArray(schemaObject.type)) {
      const uniqueTypes: ts.TypeNode[] = [];
      for (const type of schemaObject.type) {
        if (
          Array.isArray(schemaObject.oneOf) &&
          ["boolean", "string", "number", "integer", "null"].includes(type) &&
          schemaObject.oneOf.some((item) => "type" in item && item.type === type)
        ) {
          continue;
        }
        uniqueTypes.push(
          type === "null" || type === null
            ? NULL
            : transformSchemaObject(
                {
                  ...schemaObject,
                  type,
                  oneOf: undefined,
                  ...(type === "object" || type === "array" ? {} : { allOf: undefined, anyOf: undefined }),
                } as SchemaObject,
                options,
              ),
        );
      }
      return tsUnion(uniqueTypes);
    }
  }

  // 3.1 raw binary may omit `type`
  if (options.ctx.binaryAsBlob && schemaObject.type === undefined && isRawBinary(schemaObject)) {
    return BLOB;
  }

  // type: object
  const coreObjectType: ts.TypeElement[] = [];

  // discriminators: explicit mapping on schema object
  // for all magic inheritance, we will have already gathered it into
  // ctx.discriminators. But stop objects from referencing their own
  // discriminator meant for children (!schemaObject.discriminator)
  // and don't add discriminator properties if we already added/patched
  // them (options.ctx.discriminators.refsHandled.includes(options.path!).
  const inherited =
    (schemaObject.allOf || schemaObject.anyOf) &&
    !schemaObject.discriminator &&
    !options.ctx.discriminators.refsHandled.includes(options.path ?? "")
      ? options.ctx.discriminators.objects[options.path ?? ""]
      : undefined;
  // a property the schema declares itself wins over the synthetic one
  const injected =
    inherited && !("properties" in schemaObject && schemaObject.properties?.[inherited.propertyName])
      ? inherited
      : undefined;

  for (const key of schemaObject.required ?? []) {
    const fromAllOf = (schemaObject.allOf ?? []).some((item) => {
      const resolved = "$ref" in item ? options.ctx.resolve<SchemaObject>(item.$ref) : item;
      return !!resolved && "properties" in resolved && !!resolved.properties?.[key];
    });
    const discriminator =
      schemaObject.discriminator?.propertyName === key &&
      schemaObject.oneOf?.every((item) => {
        const resolved = "$ref" in item ? options.ctx.resolve<SchemaObject>(item.$ref) : item;
        return (
          !!resolved && "properties" in resolved && !!resolved.properties?.[key] && !!resolved.required?.includes(key)
        );
      });
    if (
      !("properties" in schemaObject && schemaObject.properties && key in schemaObject.properties) &&
      !fromAllOf &&
      !discriminator &&
      injected?.propertyName !== key
    ) {
      coreObjectType.push(ts.factory.createPropertySignature(undefined, tsPropertyIndex(key), undefined, UNKNOWN));
    }
  }

  if (injected) {
    coreObjectType.unshift(
      createDiscriminatorProperty(injected, { path: options.path ?? "", readonly: options.ctx.immutable }),
    );
  }

  if (
    ("properties" in schemaObject && schemaObject.properties && Object.keys(schemaObject.properties).length) ||
    ("additionalProperties" in schemaObject && schemaObject.additionalProperties) ||
    ("patternProperties" in schemaObject && schemaObject.patternProperties) ||
    ("$defs" in schemaObject && schemaObject.$defs)
  ) {
    // properties
    if ("properties" in schemaObject && schemaObject.properties && Object.keys(schemaObject?.properties).length) {
      for (const [k, v] of getEntries(schemaObject.properties ?? {}, options.ctx)) {
        if ((typeof v !== "object" && typeof v !== "boolean") || Array.isArray(v)) {
          throw new Error(
            `${options.path}: invalid property ${k}. Expected Schema Object or boolean, got ${
              Array.isArray(v) ? "Array" : typeof v
            }`,
          );
        }

        const $ref = typeof v === "object" && "$ref" in v ? v.$ref : undefined;
        const resolved = $ref ? options.ctx.resolve<SchemaObject>($ref) : undefined;
        const { readOnly, writeOnly, hasDefault } =
          typeof v === "object"
            ? {
                readOnly: "readOnly" in v ? v.readOnly : resolved?.readOnly,
                writeOnly: "writeOnly" in v ? v.writeOnly : resolved?.writeOnly,
                hasDefault: "default" in v && v.default !== undefined,
              }
            : {};

        // handle excludeDeprecated option
        if (options.ctx.excludeDeprecated) {
          if (((resolved ?? v) as SchemaObject)?.deprecated) {
            continue;
          }
        }
        let optional =
          schemaObject.required?.includes(k) ||
          (schemaObject.required === undefined && options.ctx.propertiesRequiredByDefault) ||
          (hasDefault && options.ctx.defaultNonNullable && !isRequestPath(options.path)) // can’t be required, even with defaults
            ? undefined
            : QUESTION_TOKEN;
        let type = $ref
          ? oapiRef($ref)
          : transformSchemaObject(v, {
              ...options,
              path: createRef([options.path, k]),
            });

        const enumReference = options.ctx.enum && typeof v === "object" && getDiscriminatorEnumReference(v);
        if (enumReference && "enum" in v && Array.isArray(v.enum)) {
          type = tsUnion([
            type,
            ts.factory.createTypeReferenceNode("Extract", [oapiRef(enumReference), tsUnion(v.enum.map(tsLiteral))]),
          ]);
        }

        if (typeof options.ctx.transform === "function") {
          const result = options.ctx.transform(v as SchemaObject, options);
          if (result && typeof result === "object") {
            if ("schema" in result) {
              type = result.schema;
              optional = result.questionToken ? QUESTION_TOKEN : optional;
            } else {
              type = result;
            }
          }
        }

        type = wrapWithReadWriteMarker(type, !!readOnly, !!writeOnly, options.ctx);

        let property = ts.factory.createPropertySignature(
          tsModifiers({
            readonly: options.ctx.immutable || (!options.ctx.readWriteMarkers && readOnly),
          }),
          tsPropertyIndex(k),
          optional,
          type,
        );

        // Apply transformProperty hook if available
        if (typeof options.ctx.transformProperty === "function") {
          const result = options.ctx.transformProperty(property, v as SchemaObject, {
            ...options,
            path: createRef([options.path, k]),
          });
          if (result) {
            property = result;
          }
        }

        addJSDocComment(v, property);
        coreObjectType.push(property);
      }
    }

    // $defs
    if ("$defs" in schemaObject && typeof schemaObject.$defs === "object" && Object.keys(schemaObject.$defs).length) {
      const defKeys: ts.TypeElement[] = [];
      for (const [k, v] of Object.entries(schemaObject.$defs)) {
        const defReadOnly = "readOnly" in v && !!v.readOnly;
        const defWriteOnly = "writeOnly" in v && !!v.writeOnly;
        const defType = wrapWithReadWriteMarker(
          transformSchemaObject(v, { ...options, path: createRef([options.path, "$defs", k]) }),
          defReadOnly,
          defWriteOnly,
          options.ctx,
        );

        let property = ts.factory.createPropertySignature(
          tsModifiers({
            readonly: options.ctx.immutable || (!options.ctx.readWriteMarkers && defReadOnly),
          }),
          tsPropertyIndex(k),
          undefined,
          defType,
        );

        // Apply transformProperty hook if available
        if (typeof options.ctx.transformProperty === "function") {
          const result = options.ctx.transformProperty(property, v as SchemaObject, {
            ...options,
            path: createRef([options.path, "$defs", k]),
          });
          if (result) {
            property = result;
          }
        }

        addJSDocComment(v, property);
        defKeys.push(property);
      }
      coreObjectType.push(
        ts.factory.createPropertySignature(
          undefined,
          tsPropertyIndex("$defs"),
          QUESTION_TOKEN,
          ts.factory.createTypeLiteralNode(defKeys),
        ),
      );
    }

    // additionalProperties / patternProperties
    const hasExplicitAdditionalProperties =
      typeof schemaObject.additionalProperties === "object" && Object.keys(schemaObject.additionalProperties).length;
    const hasImplicitAdditionalProperties =
      schemaObject.additionalProperties === true ||
      (typeof schemaObject.additionalProperties === "object" &&
        Object.keys(schemaObject.additionalProperties).length === 0);
    const patternProperties = hasKey(schemaObject, "patternProperties") ? schemaObject.patternProperties : undefined;
    const hasExplicitPatternProperties =
      typeof patternProperties === "object" && patternProperties !== null && Object.keys(patternProperties).length > 0;
    const stringIndexTypes = [];
    if (hasExplicitAdditionalProperties) {
      stringIndexTypes.push(transformSchemaObject(schemaObject.additionalProperties as SchemaObject, options, true));
    }
    if (hasImplicitAdditionalProperties || (!schemaObject.additionalProperties && options.ctx.additionalProperties)) {
      stringIndexTypes.push(UNKNOWN);
    }
    if (hasExplicitPatternProperties && patternProperties && typeof patternProperties === "object") {
      for (const [_, v] of getEntries(
        patternProperties as Record<string, SchemaObject | ReferenceObject>,
        options.ctx,
      )) {
        stringIndexTypes.push(transformSchemaObject(v, options));
      }
    }

    if (stringIndexTypes.length === 0) {
      return coreObjectType.length ? ts.factory.createTypeLiteralNode(coreObjectType) : undefined;
    }

    const stringIndexType = tsUnion(stringIndexTypes);

    return tsIntersection([
      ...(coreObjectType.length ? [ts.factory.createTypeLiteralNode(coreObjectType)] : []),
      ts.factory.createTypeLiteralNode([
        ts.factory.createIndexSignature(
          tsModifiers({
            readonly: options.ctx.immutable,
          }),
          [
            ts.factory.createParameterDeclaration(
              undefined,
              undefined,
              ts.factory.createIdentifier("key"),
              undefined,
              STRING,
            ),
          ],
          stringIndexType,
        ),
      ]),
    ]);
  }

  return coreObjectType.length ? ts.factory.createTypeLiteralNode(coreObjectType) : undefined;
}

/**
 * Check if an object has a key
 * @param possibleObject - The object to check
 * @param key - The key to check for
 * @returns True if the object has the key, false otherwise
 */
function hasKey<K extends string>(possibleObject: unknown, key: K): possibleObject is { [key in K]: unknown } {
  return typeof possibleObject === "object" && possibleObject !== null && key in possibleObject;
}

function tupleType(elements: ts.TypeNode[], immutable: boolean): ts.TypeNode {
  const tuple = ts.factory.createTupleTypeNode(elements);
  return immutable ? ts.factory.createTypeOperatorNode(ts.SyntaxKind.ReadonlyKeyword, tuple) : tuple;
}

function applyAdditionalPropertiesToEnum(
  hasAdditionalProperties: boolean,
  unionType: ts.TypeNode,
  schemaObject: SchemaObject,
) {
  // If additionalProperties is true, add (string & {}) to the union
  if (hasAdditionalProperties && schemaObject.type === "string") {
    const stringAndEmptyObject = tsIntersection([STRING, ts.factory.createTypeLiteralNode([])]);
    return tsUnion([unionType, stringAndEmptyObject]);
  }
  return unionType;
}

/** Wrap type with $Read or $Write marker when readWriteMarkers flag is enabled */
function wrapWithReadWriteMarker(
  type: ts.TypeNode,
  readOnly: boolean,
  writeOnly: boolean,
  ctx: { readWriteMarkers: boolean },
): ts.TypeNode {
  if (!ctx.readWriteMarkers || (readOnly && writeOnly)) {
    return type;
  }
  if (readOnly) {
    return ts.factory.createTypeReferenceNode(ts.factory.createIdentifier("$Read"), [type]);
  }
  if (writeOnly) {
    return ts.factory.createTypeReferenceNode(ts.factory.createIdentifier("$Write"), [type]);
  }
  return type;
}

const ANNOTATION_KEYS = new Set([
  "description",
  "title",
  "default",
  "example",
  "examples",
  "deprecated",
  "readOnly",
  "writeOnly",
  "xml",
  "$comment",
  "externalDocs",
]);
const TEXT_MEDIA_TYPE_RE = /^text\/|[/+](json|xml)\s*(;|$)/i;

/**
 * Raw (unencoded) binary: 3.0 `format: binary`, or 3.1 `contentMediaType` without `contentEncoding`.
 * Textual media types (`text/*`, JSON, XML) describe string contents, so they stay `string`.
 * @see https://spec.openapis.org/oas/v3.1.1.html#working-with-binary-data
 */
function isRawBinary({ format, contentMediaType, contentEncoding }: SchemaObject): boolean {
  if (contentEncoding !== undefined) {
    return false;
  }
  return format === "binary" || (typeof contentMediaType === "string" && !TEXT_MEDIA_TYPE_RE.test(contentMediaType));
}
