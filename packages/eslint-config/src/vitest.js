import plugin from "@vitest/eslint-plugin";

/** Vitest's recommended rules for test files. */
export default function vitest({
  files = ["**/*.{test,spec}.{js,mjs,cjs,jsx,ts,mts,cts,tsx}", "**/__tests__/**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}"],
} = {}) {
  return [
    {
      ...plugin.configs.recommended,
      files,
      languageOptions: { globals: plugin.environments.env.globals },
    },
  ];
}
