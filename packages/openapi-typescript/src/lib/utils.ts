import { styleText } from "node:util";
import { escapePointerFragment as escapePointer } from "@redocly/openapi-core";
import ts from "@typescript/typescript6";
import type { DiscriminatorObject, OpenAPI3, OpenAPITSOptions, ReferenceObject, SchemaObject } from "../types.js";
import { parseRef } from "./ref.js";
import { tsLiteral, tsModifiers, tsPropertyIndex } from "./ts.js";

const DEBUG_GROUPS: Record<string, "cyanBright" | "yellowBright" | "magentaBright" | "blueBright"> = {
  redoc: "cyanBright",
  lint: "yellowBright",
  bundle: "magentaBright",
  ts: "blueBright",
};

/** Given a discriminator object, get the property name */
export function createDiscriminatorProperty(
  discriminator: DiscriminatorObject,
  { path, readonly = false }: { path: string; readonly?: boolean },
): ts.TypeElement {
  // get the inferred propertyName value from the last section of the path (as the spec suggests to do)
  let value = parseRef(path).pointer.pop();
  // if mapping, and there’s a match, use this rather than the inferred name
  if (discriminator.mapping) {
    // Mapping value can either be a fully-qualified ref (#/components/schemas/XYZ) or a schema name (XYZ)
    const matchedValue = Object.entries(discriminator.mapping).find(
      ([, v]) => (!v.startsWith("#") && v === value) || (v.startsWith("#") && parseRef(v).pointer.pop() === value),
    );
    if (matchedValue) {
      value = matchedValue[0];
    }
  }
  return ts.factory.createPropertySignature(
    tsModifiers({
      readonly,
    }),
    tsPropertyIndex(discriminator.propertyName),
    undefined,
    tsLiteral(value),
  );
}

/** Whether a schema path lies in a parameter or request body, where a default does not make a value present. */
export function isRequestPath(path = ""): boolean {
  const [root, second, ...rest] = parseRef(path).pointer;
  if (root === "components" && second !== "pathItems") {
    return second === "parameters" || second === "requestBodies";
  }
  // after the path, webhook or path item name come only OpenAPI keywords, until responses or content
  let segments = root === "components" ? rest.slice(1) : rest;
  // the method name of an additional operation is not a keyword either
  if (segments[0] === "additionalOperations") {
    segments = segments.slice(2);
  }
  const keyword = segments.find((s) => ["parameters", "requestBody", "responses", "content"].includes(s));
  return keyword === "parameters" || keyword === "requestBody";
}

/** Names a generated type must not take: reserved words, the generated declarations and the types they refer to. */
export const RESERVED_NAMES = (
  "paths webhooks components operations $defs ApiPaths " +
  "Blob Exclude Extract Omit Readonly ReadonlyArray Record " +
  "FlattenedDeepRequired WithRequired $Read $Write Readable Writable " +
  "any bigint boolean never null number object string symbol undefined unknown " +
  "break case catch class const continue debugger default delete do else enum export extends false finally for " +
  "function if import in instanceof new return super switch this throw true try typeof var void while with " +
  "implements interface let package private protected public static yield await"
).split(" ");

const declarations = new WeakMap<ts.Node[], Map<string, { node: ts.Node; signature: string }>>();

/**
 * Append a declaration to `footer` under a name no other declaration there has (`Name`, `Name_2`, …).
 * A declaration with the same name and `signature` is reused instead.
 */
export function declareUnique<T extends ts.Node>(
  footer: ts.Node[],
  node: T,
  named: { readonly name: ts.PropertyName | ts.BindingName },
  signature: string,
): T {
  if (footer.includes(node)) {
    return node;
  }
  let names = declarations.get(footer);
  if (!names) {
    names = new Map(RESERVED_NAMES.map((name) => [name, { node, signature: "" }]));
    declarations.set(footer, names);
  }
  const base = (named.name as ts.Identifier).text;
  let name = base;
  for (let suffix = 2; names.has(name); suffix++) {
    const existing = names.get(name);
    if (existing?.signature === signature) {
      return existing.node as T;
    }
    name = `${base}_${suffix}`;
  }
  if (name !== base) {
    Object.assign(named, { name: ts.factory.createIdentifier(name) });
  }
  names.set(name, { node, signature });
  footer.push(node);
  return node;
}

/** Create a URI-fragment JSON Pointer, optionally extending a leading reference. */
export function createRef(parts: (number | string | undefined | null)[]): string {
  let pointer = "#";
  for (const [index, part] of parts.entries()) {
    if (part === undefined || part === null || (index === 0 && part === "")) {
      continue;
    }
    const maybeRef = index === 0 ? parseRef(String(part)).pointer : [];
    for (const fragment of maybeRef.length ? maybeRef : [String(part)]) {
      pointer += `/${encodeURIComponent(escapePointer(fragment))}`;
    }
  }
  return pointer;
}

/** Print debug message (cribbed from the `debug` package, but without all the bells & whistles */
export function debug(msg: string, group?: string, time?: number) {
  if (
    process.env.DEBUG &&
    (!group ||
      process.env.DEBUG === "*" ||
      process.env.DEBUG === "openapi-ts:*" ||
      process.env.DEBUG.toLocaleLowerCase() === `openapi-ts:${group.toLocaleLowerCase()}`)
  ) {
    const groupColor = (group && DEBUG_GROUPS[group]) || "whiteBright";
    const groupName = styleText(groupColor, `openapi-ts:${group ?? "info"}`);
    let timeFormatted = "";
    if (typeof time === "number") {
      timeFormatted = styleText("green", ` ${formatTime(time)} `);
    }
    // biome-ignore lint/suspicious/noConsole: this is a CLI
    console.debug(`  ${styleText("bold", groupName)}${timeFormatted}${msg}`);
  }
}

/** Print error message */
export function error(msg: string) {
  // biome-ignore lint/suspicious/noConsole: this is a CLI
  console.error(styleText("red", ` ✘  ${msg}`));
}

/** Format a performance log in a friendly format */
export function formatTime(t: number) {
  if (typeof t === "number") {
    if (t < 1000) {
      return `${Math.round(10 * t) / 10}ms`;
    }
    if (t < 60000) {
      return `${Math.round(t / 100) / 10}s`;
    }
    return `${Math.round(t / 6000) / 10}m`;
  }
  return t;
}

/** Call Object.entries() and optionally sort */
export function getEntries<T>(
  obj: ArrayLike<T> | Record<string, T>,
  options?: {
    alphabetize?: boolean;
    excludeDeprecated?: boolean;
  },
) {
  let entries = Object.entries(obj);
  if (options?.alphabetize) {
    entries.sort(([a], [b]) => a.localeCompare(b, "en-us", { numeric: true }));
  }
  if (options?.excludeDeprecated) {
    entries = entries.filter(([, v]) => !(v && typeof v === "object" && "deprecated" in v && v.deprecated));
  }
  return entries;
}

/** resolve a $ref in a schema */
export function resolveRef<T>(
  schema: any,
  $ref: string,
  { silent = false, visited = [] }: { silent: boolean; visited?: string[] },
): T | undefined {
  const { pointer } = parseRef($ref);
  if (!pointer.length) {
    return undefined;
  }
  let node = schema;
  for (const key of pointer) {
    if (node && typeof node === "object" && node[key]) {
      node = node[key];
    } else {
      warn(`Could not resolve $ref "${$ref}"`, silent);
      return undefined;
    }
  }

  // if this is also a $ref, keep tracing
  if (node && typeof node === "object" && node.$ref) {
    if (visited.includes(node.$ref)) {
      warn(`Could not resolve circular $ref "${$ref}"`, silent);
      return undefined;
    }
    return resolveRef(schema, node.$ref, {
      silent,
      visited: [...visited, node.$ref],
    });
  }

  return node;
}

const discriminatorEnumReferences = new WeakMap<object, string>();

export function getDiscriminatorEnumReference(schema: object): string | undefined {
  return discriminatorEnumReferences.get(schema);
}

function createDiscriminatorEnum(values: string[], prevSchema?: SchemaObject, enumReference?: string): SchemaObject {
  const schema: SchemaObject = {
    type: "string",
    enum: values,
    description: prevSchema?.description
      ? `${prevSchema.description} (enum property replaced by openapi-typescript)`
      : "discriminator enum property added by openapi-typescript",
  };
  if (enumReference) {
    discriminatorEnumReferences.set(schema, enumReference);
  }
  return schema;
}

/** Adds or replaces the discriminator enum with the passed `values` in a schema defined by `ref` */
function patchDiscriminatorEnum(
  schema: SchemaObject,
  ref: string,
  values: string[],
  discriminator: DiscriminatorObject,
  discriminatorRef: string,
  options: OpenAPITSOptions,
  preserveDeclared = false,
): boolean {
  const resolvedSchema = resolveRef<SchemaObject>(schema, ref, {
    silent: options.silent ?? false,
  });
  const parent = options.enum
    ? resolveRef<SchemaObject>(schema, discriminatorRef, { silent: options.silent ?? false })
    : undefined;
  const parentProperty = parent && "properties" in parent ? parent.properties?.[discriminator.propertyName] : undefined;
  const parentReference =
    parentProperty && typeof parentProperty === "object" && "$ref" in parentProperty ? parentProperty.$ref : undefined;
  const parentEnum = parentReference
    ? resolveRef<SchemaObject>(schema, parentReference, { silent: options.silent ?? false })
    : undefined;
  const enumReference =
    options.enum && parentEnum?.enum && values.every((value) => parentEnum.enum?.includes(value))
      ? parentReference
      : undefined;

  const members: (SchemaObject | ReferenceObject)[] = resolvedSchema ? [resolvedSchema] : [];
  const visited = new Set<SchemaObject>();
  for (const candidate of members) {
    const member =
      "$ref" in candidate
        ? resolveRef<SchemaObject>(schema, candidate.$ref, { silent: options.silent ?? false })
        : candidate;
    if (!member || visited.has(member)) {
      continue;
    }
    visited.add(member);
    if (member.allOf) {
      members.push(...member.allOf);
    }
    if (!("properties" in member)) {
      continue;
    }
    const property = member.properties?.[discriminator.propertyName];
    const declared =
      property && typeof property === "object" && "$ref" in property
        ? resolveRef<SchemaObject>(schema, property.$ref, { silent: options.silent ?? false })
        : property;
    if (resolvedSchema && declared && typeof declared === "object" && ("enum" in declared || "const" in declared)) {
      const declaredValues = declared.enum ?? [declared.const];
      if (
        preserveDeclared ||
        (values.length === declaredValues.length && values.every((value) => declaredValues.includes(value)))
      ) {
        resolvedSchema.required = Array.from(new Set([...(resolvedSchema.required ?? []), discriminator.propertyName]));
        return true;
      }
    }
  }

  if (resolvedSchema?.allOf) {
    resolvedSchema.allOf.push({
      type: "object",
      // discriminator enum properties always need to be required
      required: [discriminator.propertyName],
      properties: {
        [discriminator.propertyName]: createDiscriminatorEnum(values, undefined, enumReference),
      },
    });

    return true;
  } else if (typeof resolvedSchema === "object" && "type" in resolvedSchema && resolvedSchema.type === "object") {
    if (!resolvedSchema.properties) {
      resolvedSchema.properties = {};
    }

    // discriminator enum properties always need to be required
    if (!resolvedSchema.required) {
      resolvedSchema.required = [discriminator.propertyName];
    } else if (!resolvedSchema.required.includes(discriminator.propertyName)) {
      resolvedSchema.required.push(discriminator.propertyName);
    }

    resolvedSchema.properties[discriminator.propertyName] = createDiscriminatorEnum(
      values,
      resolvedSchema.properties[discriminator.propertyName] as SchemaObject,
      enumReference,
    );

    return true;
  }

  warn(
    `Discriminator mapping has an invalid schema (neither an object schema nor an allOf array): ${ref} => ${values.join(
      ", ",
    )} (Discriminator: ${discriminatorRef})`,
    options.silent,
  );

  return false;
}

type InternalDiscriminatorMapping = Record<string, { inferred?: string; defined?: string[] }>;

/** Return a key–value map of discriminator objects found in a schema */
export function scanDiscriminators(schema: OpenAPI3, options: OpenAPITSOptions) {
  // all discriminator objects found in the schema
  const objects: Record<string, DiscriminatorObject> = {};

  // refs of all mapped schema objects we have successfully handled to infer the discriminator enum value
  const refsHandled: string[] = [];

  // perform 2 passes: first, collect all discriminator definitions and handle oneOf and mappings
  walk(schema, (obj, path) => {
    const discriminator = obj?.discriminator as DiscriminatorObject | undefined;
    if (!discriminator?.propertyName) {
      return;
    }

    // collect discriminator object for later usage
    const ref = createRef(path);

    objects[ref] = discriminator;

    // if a mapping is available we will help Typescript to infer properties by adding the discriminator enum with its single mapped value to each schema
    // we only handle the mapping in advance for discriminator + oneOf compositions right now
    if (!obj?.oneOf || !Array.isArray(obj.oneOf)) {
      return;
    }

    const oneOf: (SchemaObject | ReferenceObject)[] = obj.oneOf;
    const mapping: InternalDiscriminatorMapping = {};

    // the mapping can be inferred from the oneOf refs next to the discriminator object
    for (const item of oneOf) {
      if ("$ref" in item) {
        // the name of the schema is the inferred discriminator enum value
        const value = item.$ref.split("/").pop();

        if (value) {
          if (!mapping[item.$ref]) {
            mapping[item.$ref] = { inferred: value };
          } else {
            mapping[item.$ref].inferred = value;
          }
        }
      }
    }

    // the mapping can be defined in the discriminator object itself
    if (discriminator.mapping) {
      for (const mappedValue in discriminator.mapping) {
        const mappedRef = discriminator.mapping[mappedValue];
        if (!mappedRef) {
          continue;
        }

        if (!mapping[mappedRef]?.defined) {
          // this overrides inferred values, but we don't need them anymore as soon as we have a defined value
          mapping[mappedRef] = { defined: [] };
        }

        mapping[mappedRef].defined?.push(mappedValue);
      }
    }

    for (const [mappedRef, { inferred, defined }] of Object.entries(mapping)) {
      if (refsHandled.includes(mappedRef)) {
        continue;
      }

      if (!inferred && !defined) {
        continue;
      }

      // prefer defined values over automatically inferred ones
      // the inferred enum values from the schema might not represent the actual enum values of the discriminator,
      // so if we have defined values, use them instead
      // biome-ignore lint/style/noNonNullAssertion: we just checked for this
      const mappedValues = defined ?? [inferred!];

      if (
        patchDiscriminatorEnum(
          schema as unknown as SchemaObject,
          mappedRef,
          mappedValues,
          discriminator,
          ref,
          options,
          !defined,
        )
      ) {
        refsHandled.push(mappedRef);
      }
    }
  });

  // second, collect the schema objects that inherit from discriminators
  // (sometimes this mapping is implicit, so it can’t be done until we know
  // about every discriminator in the document)
  walk(schema, (obj, path) => {
    if (!obj || !Array.isArray(obj.allOf)) {
      return;
    }

    for (const item of obj.allOf) {
      if ("$ref" in item) {
        if (!objects[item.$ref]) {
          return;
        }

        const ref = createRef(path);
        const discriminator = objects[item.$ref];
        const parent = resolveRef<SchemaObject>(schema, item.$ref, { silent: options.silent ?? false });
        const alternatives = [...(parent?.oneOf ?? []), ...(parent?.anyOf ?? [])];
        if (
          alternatives.length &&
          !alternatives.some((alternative) => "$ref" in alternative && alternative.$ref === ref)
        ) {
          continue;
        }
        const mappedValues: string[] = [];

        if (discriminator.mapping) {
          for (const mappedValue in discriminator.mapping) {
            if (discriminator.mapping[mappedValue] === ref) {
              mappedValues.push(mappedValue);
            }
          }

          if (mappedValues.length > 0 && !refsHandled.includes(ref)) {
            if (
              patchDiscriminatorEnum(
                schema as unknown as SchemaObject,
                ref,
                mappedValues,
                discriminator,
                item.$ref,
                options,
              )
            ) {
              refsHandled.push(ref);
            }
          }
        }

        if (!objects[ref]?.mapping) {
          objects[ref] = { ...objects[item.$ref] };
        }
      } else if (item.discriminator?.propertyName) {
        objects[createRef(path)] = { ...item.discriminator };
      }
    }
  });

  return { objects, refsHandled };
}

/** Walk through any JSON-serializable (i.e. non-circular) object */
export function walk(
  obj: unknown,
  cb: (value: Record<string, unknown>, path: (string | number)[]) => void,
  path: (string | number)[] = [],
): void {
  if (!obj || typeof obj !== "object") {
    return;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      walk(obj[i], cb, path.concat(i));
    }
    return;
  }
  cb(obj as Record<string, unknown>, path);
  for (const k of Object.keys(obj)) {
    walk((obj as Record<string, unknown>)[k], cb, path.concat(k));
  }
}

/** Print warning message */
export function warn(msg: string, silent = false) {
  if (!silent) {
    // biome-ignore lint/suspicious/noConsole: this is a CLI
    console.warn(styleText("yellow", ` ⚠  ${msg}`));
  }
}
