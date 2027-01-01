import tseslint from "typescript-eslint";

/** TypeScript parsing and the rules that need no type information. */
export default function typescript({ files = ["**/*.{ts,tsx,mts,cts}"] } = {}) {
  return tseslint.configs.recommended.map((config) => ({ ...config, files }));
}
