import babelParser from "@babel/eslint-parser";

function entry(files, parserPlugins) {
  return {
    name: "ternaus/babel",
    files,
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: { babelrc: false, configFile: false, parserOpts: { plugins: parserPlugins } },
      },
    },
  };
}

/** TypeScript parsing through Babel, for TypeScript releases that `typescript-eslint` does not support. */
export default function babel() {
  return [
    entry(["**/*.{ts,mts,cts}"], ["typescript"]),
    entry(["**/*.tsx"], ["typescript", "jsx"]),
    entry(["**/*.d.{ts,mts,cts}"], [["typescript", { dts: true }]]),
  ];
}
