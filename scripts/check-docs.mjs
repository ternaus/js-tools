// VitePress fails on dead page links but not on dead anchors, wrong canonicals or unusable social cards.
import { existsSync, globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../docs/.vitepress/dist/", import.meta.url));
const origin = "https://ternaus.github.io";
const base = "/js-tools/";
// WhatsApp wants link-preview images under 600 KB; Facebook and LinkedIn allow more.
const maxImageBytes = 600_000;

function imageError(url) {
  if (!url?.startsWith(origin + base)) {
    return `og:image is ${url}`;
  }
  const path = dist + url.slice(origin.length + base.length);
  if (!existsSync(path)) {
    return `missing og:image ${url}`;
  }
  const image = readFileSync(path);
  if (image.length >= maxImageBytes) {
    return `og:image is ${image.length} bytes, the limit is ${maxImageBytes}: ${url}`;
  }
  const isPng = image.toString("latin1", 1, 4) === "PNG";
  if (!isPng || image.readUInt32BE(16) !== 1200 || image.readUInt32BE(20) !== 630) {
    return `og:image is not a 1200x630 PNG: ${url}`;
  }
}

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
  // Files copied from docs/public, such as a site verification page, are not pages.
  const isAsset = existsSync(new URL(`../docs/public/${route.slice(base.length)}.html`, import.meta.url));
  if (route !== `${base}404` && !isAsset) {
    const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
    if (canonical !== origin + route) {
      errors.push(`${route}: canonical is ${canonical}`);
    }
    const error = imageError(html.match(/<meta property="og:image" content="([^"]*)"/)?.[1]);
    if (error) {
      errors.push(`${route}: ${error}`);
    }
  }
  for (const [, href] of html.matchAll(/<a\s[^>]*?href="([^"]*#[^"]+)"/g)) {
    const target = new URL(href.replaceAll("&amp;", "&"), origin + route);
    if (target.origin !== origin || !target.pathname.startsWith(base)) {
      continue;
    }
    // A section index is also reachable without its slash and as index.html.
    const path = target.pathname.replace(/\.html$/, "").replace(/\/index$/, "/");
    if (!(ids.get(path) ?? ids.get(`${path}/`))?.has(decodeURIComponent(target.hash.slice(1)))) {
      errors.push(`${route}: dead anchor ${href}`);
    }
  }
}
if (pages.size === 0 || errors.length > 0) {
  console.error(errors.join("\n") || `no HTML pages in ${dist}`);
  process.exit(1);
}
console.log(`checked ${pages.size} pages`);
