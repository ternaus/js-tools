# @ternaus/site-audit

One release check for a website. It audits a build directory or a running site and reports every failure, not only the first.

```sh
pnpm add -D @ternaus/site-audit
```

```sh
# A build directory: --origin is the address the site will be published at.
pnpm exec site-audit dist --origin https://example.com

# A running site under a base path.
pnpm exec site-audit https://ternaus.github.io/js-tools/

# A preview server whose pages name the production canonicals.
pnpm exec site-audit http://localhost:3000 --origin https://example.com

# Before a release: fail if a published page would disappear.
pnpm exec site-audit dist --origin https://example.com --against https://example.com
```

The exit code is 0 for a clean site, 1 when a check fails, and 2 when the audit cannot run. It needs Node.js 24.15+ or 26.

## Checks

| Name          | Fails when                                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sitemap`     | The sitemap or a shard of its sitemap index cannot be read, an entry does not answer 200 at that exact URL, is a redirect page, or a URL or shard is listed twice, or an indexable page is not listed. |
| `canonical`   | A page does not have exactly one canonical link equal to the URL it is served at, trailing slash included.                                                                                             |
| `h1`          | A page does not have exactly one `<h1>`.                                                                                                                                                               |
| `title`       | A title is missing, repeated on another page, or longer than 70 characters.                                                                                                                            |
| `description` | A meta description is missing, repeated on another page, or shorter than 90 characters.                                                                                                                |
| `og-image`    | `og:image` is missing or not absolute, does not load, is not a complete 1200×630 PNG or JPEG, or is 600,000 bytes or more (WhatsApp shows no preview).                                                 |
| `json-ld`     | A JSON-LD block does not parse.                                                                                                                                                                        |
| `links`       | An internal link does not resolve, its `#anchor` does not exist, or a relative link leaves the base path.                                                                                              |
| `noindex`     | A sitemap URL is `noindex` or `none` in its `X-Robots-Tag` header, or in a robots meta tag for `robots` or a major search crawler.                                                                     |
| `robots`      | The host's `/robots.txt` does not list the sitemap.                                                                                                                                                    |
| `preflight`   | With `--against`: a URL in the published sitemap is missing from the candidate's sitemap and the candidate does not redirect it to a listed page.                                                      |

A Google or Yandex ownership file at the root of a build (`google….html`, `yandex_….html`) is not a page. An indexable page is an HTML page that is not `404.html`, not `noindex` and not a `<meta http-equiv="refresh">` redirect. Metadata checks apply to indexable pages. Links are checked on every HTML file of a directory, and on every sitemap page of a running site.

A running site cannot be listed, so there the audit finds unlisted pages only through links from listed ones. `preflight` compares sitemaps: files and pages that the published sitemap does not list are not compared.

Crawlers read `robots.txt` only at the root of a host. The `robots` check of a directory runs when the base path is `/`; under a base path, such as a GitHub Pages project site, the build cannot supply that file, so audit the live URL.

The audit reads at most 50,000,000 bytes of a response. A larger page or sitemap fails; a link to a larger file is fine. URLs that a page names on other hosts, such as a CDN card, must resolve to public addresses.

The checks read the HTML that the server sends. Content that JavaScript adds in the browser is not seen. Images are checked for whole chunks and markers, not decoded.

## Configuration

Pass `--config site-audit.config.mjs` (or a `.json` file). A directory or URL on the command line overrides the config.

```js
export default {
  dir: "dist", // relative to this file
  origin: "https://example.com",
  base: "/docs/",
  sitemap: "sitemap.xml", // relative to the base
  limits: { titleMax: 70, descriptionMin: 90, imageMaxBytes: 600_000 },
  ignore: ["google*", "drafts/**"], // URL paths relative to the base
  disable: ["robots"],
  overrides: [{ pages: ["zh/**"], limits: { descriptionMin: 30 } }], // later entries win
  hashRoutes: ["map/"], // JavaScript handles the anchors of these pages
  ignoreImages: ["og/**"], // cards produced at request time
  robotsMeta: ["robots"], // only these meta names make a page noindex
  trailingSlash: true, // the host serves a/index.html at a/; false: at a
  cleanUrls: true, // the host serves a.html at a
  checks: "audit-checks.mjs", // or an array of checks
};
```

`ignore` removes pages from every check, including links that point at them and the preflight comparison. Unknown option, limit and check names are errors, so a typo cannot turn a rule off.

### Your own checks

A check returns one entry per failure. `site.documents` holds the parsed pages, and `site.get(url)` reads any file or page.

```js
export default [
  {
    name: "promo",
    run: ({ documents }) =>
      documents
        .filter(({ page }) => !page.links.includes("https://github.com/albumentations-team/AlbumentationsX"))
        .map(({ url }) => ({ url, message: "has no promotion link" })),
  },
];
```

## API

```js
import { audit } from "@ternaus/site-audit";

const { pages, failures } = await audit({ dir: "dist", origin: "https://example.com" });
for (const { check, url, message } of failures) {
  console.error(`${check}: ${url} ${message}`);
}
```
