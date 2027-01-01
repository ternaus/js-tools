/** Every rule the shared configuration turns off, grouped by the reason. */
export const EXCEPTIONS = Object.freeze([
  {
    reason: "Size limits: review decides when to split a file, a function or a class.",
    rules: [
      "complexity/noExcessiveLinesPerFunction",
      "style/noExcessiveClassesPerFile",
      "style/noExcessiveLinesPerFile",
    ],
  },
  {
    reason: "`void promise` is how a deliberately unawaited promise is marked.",
    rules: ["complexity/noVoid"],
  },
  {
    reason: "Server code, build scripts and configs import Node.js modules.",
    rules: ["correctness/noNodejsModules"],
  },
  {
    reason: "Same: Node.js code reads the `process` global.",
    rules: ["correctness/noProcessGlobal"],
  },
  {
    reason: "Vue, Qwik, Solid and React Native only; these configs target React on the web.",
    rules: [
      "correctness/noQwikUseVisibleTask",
      "correctness/noReactNativeRawText",
      "correctness/noSolidDestructuredProps",
      "correctness/noVueDataObjectDeclaration",
      "correctness/noVueDuplicateKeys",
      "correctness/noVueImportCompilerMacros",
      "correctness/noVueRefAsOperand",
      "correctness/noVueReservedKeys",
      "correctness/noVueReservedProps",
      "correctness/noVueSetupPropsReactivityLoss",
      "correctness/noVueVIfWithVFor",
      "correctness/noVueVOnNumberValues",
      "correctness/useQwikClasslist",
      "correctness/useQwikLoaderLocation",
      "correctness/useQwikMethodUsage",
      "correctness/useQwikValidLexicalScope",
      "correctness/useReactNativePlatformComponents",
      "correctness/useVueVForKey",
      "correctness/useVueValidTemplateRoot",
      "correctness/useVueValidVBind",
      "correctness/useVueValidVCloak",
      "correctness/useVueValidVElse",
      "correctness/useVueValidVElseIf",
      "correctness/useVueValidVFor",
      "correctness/useVueValidVHtml",
      "correctness/useVueValidVIf",
      "correctness/useVueValidVOn",
      "correctness/useVueValidVOnce",
      "correctness/useVueValidVPre",
      "correctness/useVueValidVText",
      "performance/useSolidForComponent",
      "performance/useVueVapor",
      "style/noReactNativeLiteralColors",
      "style/noVueOptionsApi",
      "style/useVueConsistentDefinePropsDeclaration",
      "style/useVueConsistentVBindStyle",
      "style/useVueConsistentVOnStyle",
      "style/useVueDefineMacrosOrder",
      "style/useVueHyphenatedAttributes",
      "style/useVueMultiWordComponentNames",
      "style/useVueNextTickPromise",
      "suspicious/noReactNativeDeepImports",
      "suspicious/noReactSpecificProps",
      "suspicious/noVueArrowFuncInWatch",
    ],
  },
  {
    reason: "In workspaces, tests and tools use dependencies declared by the root package.",
    rules: ["correctness/noUndeclaredDependencies"],
  },
  {
    reason: "TypeScript already checks this, and resolves what Biome cannot.",
    rules: ["correctness/noUnresolvedImports"],
  },
  {
    reason: "Bundler module resolution allows extensionless imports; Node rejects a missing extension at run time.",
    rules: ["correctness/useImportExtensions"],
  },
  {
    reason: "Static anchors and section ids are intentional on content pages.",
    rules: ["correctness/useUniqueElementIds"],
  },
  {
    reason: "Sequential awaits are deliberate where order or rate limits matter.",
    rules: ["performance/noAwaitInLoops"],
  },
  {
    reason: "React 19 with the React Compiler does not need hoisted callbacks.",
    rules: ["performance/noJsxPropsBind"],
  },
  {
    reason: "`import * as z` is the documented API of several libraries, and bundlers tree-shake it.",
    rules: ["performance/noNamespaceImport"],
  },
  {
    reason: "An entropy heuristic that reports hashes, URLs and identifiers; use a secret scanner.",
    rules: ["security/noSecrets"],
  },
  {
    reason: "Style: rejects ordinary React and TypeScript code without finding defects.",
    rules: [
      "style/noContinue",
      "style/noImplicitBoolean",
      "style/noIncrementDecrement",
      "style/noJsxLiterals",
      "style/noMagicNumbers",
      "style/noNestedTernary",
      "style/noParameterProperties",
      "style/noTernary",
      "style/useDestructuring",
      "style/useExportsLast",
      "style/useGlobalThis",
      "suspicious/noBitwiseOperators",
    ],
  },
  {
    reason: "Next.js pages, layouts and tool configs must use default exports.",
    rules: ["style/noDefaultExport"],
  },
  {
    reason: "Server and build configuration is read from the environment.",
    rules: ["style/noProcessEnv"],
  },
  {
    reason: "Names come from APIs, databases and generated types that the code does not choose.",
    rules: ["style/useNamingConvention"],
  },
]);

/** Rules that stay on with options. */
export const OPTIONS = Object.freeze({
  // Next.js reads these exports from component modules, and Fast Refresh handles them.
  "style/useComponentExportOnlyModules": {
    allowExportNames: [
      "alt",
      "contentType",
      "dynamic",
      "dynamicParams",
      "generateMetadata",
      "generateStaticParams",
      "metadata",
      "revalidate",
      "runtime",
      "size",
      "viewport",
    ],
  },
});
