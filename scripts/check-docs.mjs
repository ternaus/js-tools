// VitePress fails on dead page links but not on dead anchors or wrong canonicals.
import { existsSync, globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../docs/.vitepress/dist/", import.meta.url));
const origin = "https://ternaus.github.io";
const base = "/js-tools/";

const pages = new Map(
  globSync("**/*.html", { cwd: dist }).map((file) => {
    const route =
      base +
      file
        .replaceAll("\\", "/")
        .replace(/(^|\/)index\.html$/, "$1")
        .replace(/\.html$/, "");
    return [route, readFileSync(`${dist}/${file}`, "utf8")];
  }),
);
const ids = new Map(
  [...pages].map(([route, html]) => [route, new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]))]),
);
const errors = [];
for (const [route, html] of pages) {
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
  // Files copied from docs/public, such as a site verification page, are not pages.
  const isAsset = existsSync(new URL(`../docs/public/${route.slice(base.length)}.html`, import.meta.url));
  if (route !== `${base}404` && !isAsset && canonical !== origin + route) {
    errors.push(`${route}: canonical is ${canonical}`);
  }
  for (const [, href] of html.matchAll(/<a\s[^>]*?href="([^"]*#[^"]+)"/g)) {
    const target = new URL(href.replaceAll("&amp;", "&"), origin + route);
    const targetIds = ids.get(target.pathname.replace(/\.html$/, ""));
    if (target.origin === origin && targetIds && !targetIds.has(decodeURIComponent(target.hash.slice(1)))) {
      errors.push(`${route}: dead anchor ${href}`);
    }
  }
}
if (pages.size === 0 || errors.length > 0) {
  console.error(errors.join("\n") || `no HTML pages in ${dist}`);
  process.exit(1);
}
console.log(`checked ${pages.size} pages`);
