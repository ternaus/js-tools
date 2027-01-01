import next from "@next/eslint-plugin-next";

/** The Next.js Core Web Vitals rules. */
export default function nextjs({ files = ["**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}"] } = {}) {
  return [{ ...next.configs["core-web-vitals"], files }];
}
