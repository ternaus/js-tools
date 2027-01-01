import path from "node:path";
import { type Page, parseHtml, parseSitemap } from "./parse.js";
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
  sitemapUrl: string;
  /** Every URL listed by the sitemap and its shards, without ignored ones. */
  sitemap: Set<string>;
  sitemapErrors: { url: string; message: string }[];
  /** In directory mode every HTML file; in live mode every sitemap page that answers 200. */
  documents: Document[];
  ignored(url: string): boolean;
}

export interface SiteOptions {
  root: string;
  sitemap: string;
  ignore: string[];
  trailingSlash: boolean;
  cleanUrls: boolean;
}

const CONCURRENCY = 16;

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

export function ignoreMatcher(root: string, patterns: string[]): (url: string) => boolean {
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
  const visited = new Set<string>();
  async function visit(url: string): Promise<void> {
    if (visited.has(url)) {
      return;
    }
    visited.add(url);
    const resource = await source.get(url);
    if (resource.status !== 200) {
      errors.push({ url, message: `sitemap answers ${describeStatus(resource)}` });
      return;
    }
    const sitemap = parseSitemap(resource.body);
    if (!sitemap) {
      errors.push({ url, message: "is not a sitemap or sitemap index" });
      return;
    }
    const shards: string[] = [];
    for (const location of sitemap.locations) {
      const href = URL.canParse(location) ? new URL(location).href : undefined;
      if (!href?.startsWith(root)) {
        errors.push({ url, message: `lists a URL outside ${root}: ${location}` });
      } else if (sitemap.kind === "sitemapindex") {
        shards.push(href);
      } else if (urls.has(href)) {
        errors.push({ url, message: `lists a URL twice: ${href}` });
      } else {
        urls.add(href);
      }
    }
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
  const ignored = ignoreMatcher(root, options.ignore);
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
    page: parseHtml(resource.body.toString("utf8")),
    notFoundPage,
    robotsHeader: resource.robotsHeader,
  });

  let documents: Document[];
  if (directory) {
    const files = directory.documents.filter(([url]) => !ignored(url));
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

  return {
    root,
    mode: directory ? "directory" : "live",
    get: (url) => source.get(url),
    sitemapUrl,
    sitemap,
    sitemapErrors: errors,
    documents,
    ignored,
  };
}
