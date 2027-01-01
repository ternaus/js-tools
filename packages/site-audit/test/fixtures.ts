import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";

export const ORIGIN = "https://example.test";
export const BASE = "/docs/";
export const ROOT = ORIGIN + BASE;

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(data.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(crc32(body), body.length + 4);
  return result;
}

/** A decodable black grayscale PNG, padded with a text chunk to `size` bytes. */
export function png(width = 1200, height = 630, size = 0): Buffer {
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 0, 0]);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  const signature = Buffer.from("89504e470d0a1a0a", "hex");
  const head = chunk("IHDR", header);
  const data = chunk("IDAT", deflateSync(Buffer.alloc((width + 1) * height)));
  const end = chunk("IEND", Buffer.alloc(0));
  const padding = size - signature.length - head.length - data.length - end.length - 12;
  const text = padding >= 0 ? [chunk("tEXt", Buffer.alloc(padding))] : [];
  return Buffer.concat([signature, head, ...text, data, end]);
}

/** A decodable gray baseline JPEG: one-symbol Huffman tables make every block the two bits `00`. */
export function jpeg(width = 1200, height = 630): Buffer {
  const segment = (marker: number, data: number[]) => [0xff, marker, 0, data.length + 2, ...data];
  const table = (kind: number) => [kind, 1, ...new Array<number>(15).fill(0), 0];
  const bits = 2 * Math.ceil(width / 8) * Math.ceil(height / 8);
  const scan = new Array<number>(Math.ceil(bits / 8)).fill(0);
  if (bits % 8) {
    scan[scan.length - 1] = 0xff >> (bits % 8);
  }
  return Buffer.from([
    0xff,
    0xd8,
    ...segment(0xdb, [0, ...new Array<number>(64).fill(1)]),
    ...segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]),
    ...segment(0xc4, table(0x00)),
    ...segment(0xc4, table(0x10)),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]),
    ...scan,
    0xff,
    0xd9,
  ]);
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

export interface ServeOptions {
  /** The host's `/robots.txt`. */
  robots?: string;
  /** `Location` of routes that answer 301. */
  redirects?: Record<string, string>;
  /** Extra response headers of a file. */
  headers?: Record<string, Record<string, string>>;
}

/** Serves `files` under the base path; `about` answers with `about.html`, and `guide` redirects to `guide/`. */
export async function serve(files: Files, options: ServeOptions = {}): Promise<{ url: string; close: () => void }> {
  const directory = await build(files);
  const { robots = `Sitemap: ${ROOT}sitemap.xml`, redirects = {}, headers = {} } = options;
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "/", ORIGIN);
    if (pathname === "/robots.txt" && robots) {
      response.writeHead(200).end(robots);
      return;
    }
    const route = pathname.slice(BASE.length);
    const location = redirects[route] ?? (files[`${route}/index.html`] === undefined ? undefined : `${pathname}/`);
    if (location !== undefined) {
      response.writeHead(301, { location }).end();
      return;
    }
    const name = [route, `${route}.html`, `${route}index.html`].find((file) => files[file] !== undefined);
    if (name === undefined) {
      response.writeHead(404).end();
      return;
    }
    const type = name.endsWith(".html") ? "text/html" : "application/octet-stream";
    response.writeHead(200, { "content-type": type, ...headers[name] });
    response.end(await readFile(path.join(directory, name)));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}${BASE}`, close: () => server.close() };
}

export async function cleanUp(): Promise<void> {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
}
