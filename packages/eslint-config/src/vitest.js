import plugin from "@vitest/eslint-plugin";

/** Vitest's recommended rules for test files. */
export default function vitest({ files = ["**/*.{test,spec}.{js,mjs,jsx,ts,mts,tsx}", "**/__tests__/**"] } = {}) {
  return [
    {
      ...plugin.configs.recommended,
      files,
      languageOptions: { globals: plugin.environments.env.globals },
    },
  ];
}
