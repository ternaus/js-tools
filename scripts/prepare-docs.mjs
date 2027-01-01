import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import plugin from "../packages/eslint-plugin-react/index.js";

const packageRoot = new URL("../packages/eslint-plugin-react/", import.meta.url);
const siteRoot = new URL("../docs/eslint-plugin-react/", import.meta.url);
const packageUrl = "https://github.com/ternaus/js-tools/tree/main/packages/eslint-plugin-react";
rmSync(siteRoot, { recursive: true, force: true });
mkdirSync(siteRoot, { recursive: true });
cpSync(new URL("docs/", packageRoot), siteRoot, { recursive: true });
writeFileSync(
  new URL("index.md", siteRoot),
  readFileSync(new URL("README.md", packageRoot), "utf8").replace(
    /\]\((?!#|[a-z]+:|\/)([^)]+)\)/g,
    (_, target) =>
      `](${target.startsWith("docs/") ? target.slice(5).replace("README.md", "index.md") : `${packageUrl}/${target}`})`,
  ),
);
renameSync(new URL("rules/README.md", siteRoot), new URL("rules/index.md", siteRoot));
const catalog = new URL("rules/index.md", siteRoot);
writeFileSync(catalog, readFileSync(catalog, "utf8").replace("../../README.md", packageUrl));
const upstreamSupport = new URL("upstream-rule-support.md", siteRoot);
writeFileSync(upstreamSupport, readFileSync(upstreamSupport, "utf8").replace("rules/README.md", "rules/index.md"));
for (const path of ["html-react-attribute-contract.md", "rules/no-invalid-html-attribute.md"]) {
  const file = new URL(path, siteRoot);
  writeFileSync(file, readFileSync(file, "utf8").replace(/\]\(\.\.\/(?:\.\.\/)?(lib|tests)\//g, `](${packageUrl}/$1/`));
}
for (const name of ["openapi-typescript-helpers", "site-audit", "repo-checks", "biome-config", "eslint-config"]) {
  const target = new URL(`../docs/${name}/`, import.meta.url);
  mkdirSync(target, { recursive: true });
  cpSync(new URL(`../packages/${name}/README.md`, import.meta.url), new URL("index.md", target));
}

// Search results show these; the Markdown sources are package files, which carry no frontmatter.
const descriptions = {
  "biome-config/index":
    "Shared Biome configuration with every rule enabled, documented exceptions and per-project overrides for our websites.",
  "eslint-config/index":
    "Shared ESLint 10 flat config that switches off what Biome already checks and adds opt-in TypeScript, Next.js and test rules.",
  "eslint-plugin-react/index":
    "Install @ternaus/eslint-plugin-react: React 19 lint rules for ESLint 10 flat config that cover what Biome does not check.",
  "eslint-plugin-react/rules/index":
    "Catalog of every rule in @ternaus/eslint-plugin-react, with presets, autofixes and the React APIs and JSX patterns each checks.",
  "openapi-typescript-helpers/index":
    "TypeScript helper types that extract paths, methods, request bodies and success or error responses from OpenAPI declarations.",
  "repo-checks/index":
    "Check lint suppressions, Biome exceptions and GitHub workflow security in any repository with one command-line tool.",
  "site-audit/index":
    "Check a static build or live website before release: sitemap, canonicals, metadata, social cards, links, anchors and lost pages.",
  ...Object.fromEntries(
    Object.entries(plugin.rules).map(([name, rule]) => [
      `eslint-plugin-react/rules/${name}`,
      `${rule.meta.docs.description.replace(/\.$/, "")}. The react/${name} rule of @ternaus/eslint-plugin-react for ESLint 10 and React 19.`,
    ]),
  ),
};
for (const [page, description] of Object.entries(descriptions)) {
  const file = new URL(`../docs/${page}.md`, import.meta.url);
  if (existsSync(file)) {
    writeFileSync(file, `---\ndescription: ${JSON.stringify(description)}\n---\n\n${readFileSync(file, "utf8")}`);
  }
}
