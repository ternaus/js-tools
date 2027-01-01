import js from "@eslint/js";
import react from "@ternaus/eslint-plugin-react";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

import owned from "./biome-owned.json" with { type: "json" };
import { biomeRulesOff, isBiomeOwned } from "./project-biome.js";

/** The entry that switches off every ESLint rule whose Biome replacements all run in the given project. */
function ownedBy(directory) {
  const off = biomeRulesOff(directory);
  return Object.freeze({
    name: "ternaus/biome-owned",
    rules: Object.freeze(
      Object.fromEntries(
        Object.entries(owned)
          .filter(([, replacements]) => isBiomeOwned(replacements, off))
          .map(([rule]) => [rule, "off"]),
      ),
    ),
  });
}

/** Every ESLint rule Biome reports, switched off. Keep it after the entries that enable rules. */
export const biomeOwned = ownedBy(process.cwd());

function asError(setting) {
  const [severity, ...options] = Array.isArray(setting) ? setting : [setting];
  if (severity !== "warn" && severity !== 1) {
    return setting;
  }
  return Array.isArray(setting) ? ["error", ...options] : "error";
}

/** Turns every `warn` of the given config entries into `error`. */
export function promoteWarnings(configs) {
  return configs.map((config) =>
    config.rules
      ? {
          ...config,
          rules: Object.fromEntries(Object.entries(config.rules).map(([rule, setting]) => [rule, asError(setting)])),
        }
      : config,
  );
}

/** Flattens configs, promotes their warnings and switches off what Biome owns. */
export function finalize(...configs) {
  return [...promoteWarnings(defineConfig(...configs)), ownedBy(process.cwd())];
}

export const base = Object.freeze([
  {
    name: "ternaus/linter-options",
    linterOptions: { reportUnusedDisableDirectives: "error", reportUnusedInlineConfigs: "error" },
  },
  globalIgnores(["**/.next/**", "**/out/**", "**/dist/**", "**/coverage/**", "**/next-env.d.ts"], "ternaus/ignores"),
  {
    name: "ternaus/javascript",
    files: ["**/*.{js,mjs,cjs,jsx}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  js.configs.recommended,
  react.configs.flat.recommended,
  // Only in the plugin's `all` preset, and Biome has no equivalent.
  { name: "ternaus/react", rules: { "react/no-fetch-in-effect": "error" } },
  reactHooks.configs.flat["recommended-latest"],
]);

/**
 * The shared base, the given configs, warnings as errors, and Biome's rules off.
 *
 * To turn a Biome-owned rule back on, append an entry to the returned array.
 */
export default function ternaus(...configs) {
  return finalize(...base, ...configs);
}
