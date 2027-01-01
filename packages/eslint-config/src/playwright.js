import plugin from "eslint-plugin-playwright";

/** Playwright's recommended rules for end-to-end tests. */
export default function playwright({ files = ["**/e2e/**/*.{js,mjs,cjs,ts,mts,cts,tsx}"] } = {}) {
  return [{ ...plugin.configs["flat/recommended"], files }];
}
