import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

export const ORIGIN = "https://example.test";
export const BASE = "/docs/";
export const ROOT = ORIGIN + BASE;

export function png(width = 1200, height = 630, size = 24): Buffer {
  const image = Buffer.alloc(size);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(image);
  image.writeUInt32BE(width, 16);
  image.writeUInt32BE(height, 20);
  return image;
}

export function jpeg(width = 1200, height = 630): Buffer {
  // SOI, a JFIF-like APP0 segment, then a baseline start-of-frame.
  const image = Buffer.from("ffd8ffe000040000ffc000110800000000000000", "hex");
  image.writeUInt16BE(height, 13);
  image.writeUInt16BE(width, 15);
  return image;
}

export interface PageParts {
  title?: string;
  description?: string;
  canonical?: string;
  image?: string;
  head?: string;
  body?: string;
}

export function page(route: string, parts: PageParts = {}): string {
  const name = route || "home";
  const {
    title = `Guide ${name}`,
    description = `The ${name} page of the fixture site, described at a length that satisfies the minimum of ninety characters.`,
    canonical = ROOT + route,
    image = `${ROOT}card.png`,
    head = "",
    body = `<h1>${title}</h1>`,
  } = parts;
  return `<!doctype html><html><head><title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${canonical}">
<meta property="og:image" content="${image}">
<script type="application/ld+json">{"@type":"WebPage"}</script>${head}</head><body>${body}</body></html>`;
}

export function sitemap(urls: string[]): string {
  const entries = urls.map((url) => `<url><loc>${url}</loc></url>`).join("");
  return `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}</urlset>`;
}

export type Files = Record<string, string | Buffer>;

/** A site that passes every check, served at a base path. */
export function site(overrides: Partial<Files> = {}): Files {
  const files: Partial<Files> = {
    "index.html": page("", {
      body: '<h1 id="top-heading">Home</h1><a href="guide/">guide</a><a href="/docs/about#team">team</a>',
    }),
    "guide/index.html": page("guide/", {
      body: '<h1>Guide</h1><a href="../">home</a><a href="/docs/guide/index.html">self</a><a href="/docs/guide">slashless</a>',
    }),
    "about.html": page("about", { body: '<h1>About</h1><h2 id="team">Team</h2><a href="#team">team</a>' }),
    "404.html": '<!doctype html><title>Not found</title><h1>404</h1><a href="/docs/">home</a>',
    "card.png": png(),
    "robots.txt": `User-agent: *\nAllow: /\nSitemap: ${ROOT}sitemap.xml\n`,
    "sitemap.xml": sitemap([ROOT, `${ROOT}guide/`, `${ROOT}about`]),
    ...overrides,
  };
  return Object.fromEntries(Object.entries(files).filter(([, content]) => content !== undefined)) as Files;
}

const directories: string[] = [];

export async function build(files: Files): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "site-audit-"));
  directories.push(directory);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(directory, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return directory;
}

/** Serves `files` under the base path; `about` answers with `about.html`, and `guide` redirects to `guide/`. */
export async function serve(files: Files): Promise<{ url: string; close: () => void }> {
  const directory = await build(files);
  const server = createServer(async (request, response) => {
    const route = new URL(request.url ?? "/", ORIGIN).pathname.slice(BASE.length);
    if (files[`${route}/index.html`] !== undefined) {
      response.writeHead(301, { location: `${BASE}${route}/` }).end();
      return;
    }
    const name = [route, `${route}.html`, `${route}index.html`].find((file) => files[file] !== undefined);
    if (name === undefined) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": name.endsWith(".html") ? "text/html" : "application/octet-stream" });
    response.end(await readFile(path.join(directory, name)));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}${BASE}`, close: () => server.close() };
}

export async function cleanUp(): Promise<void> {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
}
