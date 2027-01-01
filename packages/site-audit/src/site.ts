import path from "node:path";
import { MAX_BODY_BYTES, type Page, parseHtml, parseSitemap, type Sitemap } from "./parse.js";
import { type DirectorySource, directorySource, liveSource, type Resource, type Source } from "./source.js";

export interface Document {
  url: string;
  page: Page;
  /** Served with a 404 page's file name, so it is not an indexable page. */
  notFoundPage: boolean;
  robotsHeader?: string;
}

export interface Finding {
  check: string;
  /** Page or resource the failure is about. */
  url: string;
  message: string;
}

export interface Site {
  /** Canonical origin and base path, with a trailing slash. */
  root: string;
  mode: "directory" | "live";
  get: Source["get"];
  /** Reads a URL outside the site over HTTP. */
  external: Source["get"];
  /**
   * The host's `/robots.txt`, the only one crawlers read. Undefined for a directory served under a base
   * path: the build cannot supply that file.
   */
  robots(): Promise<Resource | undefined>;
  sitemapUrl: string;
  /** Every URL listed by the sitemap and its shards, without ignored ones. */
  sitemap: Set<string>;
  sitemapErrors: { url: string; message: string }[];
  /** In directory mode every HTML file; in live mode every sitemap page that answers 200. */
  documents: Document[];
  ignored(url: string): boolean;
  /** The anchors of this page are read by its JavaScript. */
  hashRoute(url: string): boolean;
  /** This og:image is produced at request time, so its file is not checked. */
  ignoredImage(url: string): boolean;
  /** Parses a page with the site's robots meta names. */
  parse(html: string): Page;
}

export interface SiteOptions {
  root: string;
  sitemap: string;
  ignore: string[];
  trailingSlash: boolean;
  cleanUrls: boolean;
  hashRoutes: string[];
  ignoreImages: string[];
  robotsMeta: readonly string[];
}

const CONCURRENCY = 16;

/** Search engines prescribe the content of these ownership files, so they are not pages. */
const VERIFICATION_FILE = /^(google[0-9a-f]+|yandex_[0-9a-f]+)\.html$/;

export async function mapConcurrent<T, R>(items: Iterable<T>, run: (item: T) => Promise<R>): Promise<R[]> {
  const queue = [...items];
  const results = new Array<R>(queue.length);
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const index = next;
      next += 1;
      results[index] = await run(queue[index] as T);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

export function describeStatus(resource: Resource): string {
  return resource.status === 0 ? `request failed (${resource.error})` : `HTTP ${resource.status}`;
}

export function routeMatcher(root: string, patterns: string[]): (url: string) => boolean {
  return (url) => {
    if (!url.startsWith(root)) {
      return false;
    }
    const route = url.slice(root.length).split(/[?#]/, 1)[0] ?? "";
    return patterns.some((pattern) => path.posix.matchesGlob(route, pattern));
  };
}

export async function readSitemap(
  source: Source,
  root: string,
  sitemapUrl: string,
): Promise<{ urls: Set<string>; errors: { url: string; message: string }[] }> {
  const urls = new Set<string>();
  const errors: { url: string; message: string }[] = [];
  // Every sitemap an index names, so that a shard listed twice is reported and a cycle ends.
  const listed = new Set([sitemapUrl]);
  function add(listedIn: string, kind: Sitemap["kind"], location: string): string | undefined {
    const href = URL.canParse(location) ? new URL(location).href : undefined;
    if (!href?.startsWith(root)) {
      errors.push({ url: listedIn, message: `lists a URL outside ${root}: ${location}` });
      return;
    }
    const seen = kind === "sitemapindex" ? listed : urls;
    if (seen.has(href)) {
      errors.push({ url: listedIn, message: `lists a URL twice: ${href}` });
      return;
    }
    seen.add(href);
    return kind === "sitemapindex" ? href : undefined;
  }
  async function visit(url: string): Promise<void> {
    const resource = await source.get(url);
    if (resource.status !== 200 || resource.oversized) {
      const problem = resource.oversized ? `is over ${MAX_BODY_BYTES} bytes` : `answers ${describeStatus(resource)}`;
      errors.push({ url, message: `sitemap ${problem}` });
      return;
    }
    let sitemap: Sitemap | undefined;
    try {
      sitemap = parseSitemap(resource.body);
    } catch (error) {
      errors.push({ url, message: `sitemap cannot be decompressed: ${(error as Error).message}` });
      return;
    }
    if (!sitemap) {
      errors.push({ url, message: "is not a sitemap or sitemap index" });
      return;
    }
    const { kind, locations } = sitemap;
    const shards = locations.map((location) => add(url, kind, location)).filter((shard) => shard !== undefined);
    await mapConcurrent(shards, visit);
  }
  await visit(sitemapUrl);
  if (urls.size === 0 && errors.length === 0) {
    errors.push({ url: sitemapUrl, message: "lists no pages" });
  }
  return { urls, errors };
}

export async function loadSite(options: SiteOptions, target: { dir: string } | { url: string }): Promise<Site> {
  const { root } = options;
  const ignored = routeMatcher(root, options.ignore);
  const robotsMeta = new Set(options.robotsMeta.map((name) => name.toLowerCase()));
  const parse = (html: string) => parseHtml(html, robotsMeta);
  let directory: DirectorySource | undefined;
  let source: Source;
  if ("dir" in target) {
    directory = await directorySource(target.dir, options);
    source = directory;
  } else {
    source = liveSource(root, target.url);
  }
  const sitemapUrl = new URL(options.sitemap, root).href;
  const { urls, errors } = await readSitemap(source, root, sitemapUrl);
  const sitemap = new Set([...urls].filter((url) => !ignored(url)));

  const toDocument = (resource: Resource, url: string, notFoundPage: boolean): Document => ({
    url,
    page: parse(resource.body.toString("utf8")),
    notFoundPage,
    robotsHeader: resource.robotsHeader,
  });

  let documents: Document[];
  if (directory) {
    const files = directory.documents.filter(([url, file]) => !(ignored(url) || VERIFICATION_FILE.test(file)));
    documents = await mapConcurrent(files, async ([url, file]) =>
      toDocument(await directory.get(url), url, file === "404.html" || file.endsWith("/404.html")),
    );
  } else {
    const fetched = await mapConcurrent(sitemap, async (url) => {
      const resource = await source.get(url);
      return resource.status === 200 && resource.html && !resource.redirected
        ? toDocument(resource, url, false)
        : undefined;
    });
    documents = fetched.filter((document) => document !== undefined);
  }

  const hostRoot = new URL("/", root).href;
  let robots: () => Promise<Resource | undefined>;
  if ("url" in target) {
    const host = liveSource(hostRoot, new URL("/", target.url).href);
    robots = () => host.get(`${hostRoot}robots.txt`);
  } else {
    robots = async () => (root === hostRoot ? await source.get(`${root}robots.txt`) : undefined);
  }
  const external = directory ? liveSource(root, root) : source;

  return {
    root,
    mode: directory ? "directory" : "live",
    get: (url) => source.get(url),
    external: (url) => external.get(url),
    robots,
    sitemapUrl,
    sitemap,
    sitemapErrors: errors,
    documents,
    ignored,
    hashRoute: routeMatcher(root, options.hashRoutes),
    ignoredImage: routeMatcher(root, options.ignoreImages),
    parse,
  };
}
