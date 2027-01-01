import tseslint from "typescript-eslint";

/** TypeScript parsing and the type-checked rules. `tsconfigRootDir` is the directory of the project. */
export default function typed({ tsconfigRootDir, files = ["**/*.{ts,tsx,mts,cts}"] }) {
  return [
    ...tseslint.configs.recommendedTypeChecked.map((config) => ({ ...config, files })),
    {
      name: "ternaus/typed",
      files,
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir } },
    },
  ];
}
