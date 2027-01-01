import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export interface Resource {
  /** 0 when the request itself failed. */
  status: number;
  /** URL that answers with the body, on the site's canonical origin. */
  url: string;
  redirected: boolean;
  html: boolean;
  body: Buffer;
  robotsHeader?: string;
  error?: string;
}

export interface Source {
  get(url: string): Promise<Resource>;
}

export interface DirectoryOptions {
  /** Canonical site root, with a trailing slash. */
  root: string;
  trailingSlash: boolean;
  cleanUrls: boolean;
}

export interface DirectorySource extends Source {
  /** HTML files as `[url, file]`, where `url` is the address the host serves the file at. */
  documents: [string, string][];
}

const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 30_000;
const INDEX = /(^|\/)index\.html$/;

function notFound(url: string): Resource {
  return { status: 404, url, redirected: false, html: false, body: Buffer.alloc(0) };
}

function decodePath(value: string): string {
  try {
    return decodeURIComponent(value).normalize("NFC");
  } catch {
    return value;
  }
}

/**
 * Serves a build directory the way a static host does. Lookups go through the listing, so they stay
 * case-sensitive on Windows and macOS and cannot leave the directory.
 */
export async function directorySource(directory: string, options: DirectoryOptions): Promise<DirectorySource> {
  const { root, trailingSlash, cleanUrls } = options;
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = new Map<string, string>();
  for (const entry of entries) {
    if (entry.isFile()) {
      const absolute = path.join(entry.parentPath, entry.name);
      const relative = path.relative(directory, absolute).split(path.sep).join("/").normalize("NFC");
      files.set(relative, absolute);
    }
  }

  function servedUrl(file: string): string {
    let route = file;
    if (INDEX.test(file)) {
      route = file.replace(INDEX, "$1");
      if (!trailingSlash) {
        route = route.replace(/\/$/, "");
      }
    } else if (cleanUrls) {
      route = file.replace(/\.html$/, "");
    }
    return new URL(root + route.split("/").map(encodeURIComponent).join("/")).href;
  }

  function findFile(route: string): string | undefined {
    if (route === "" || route.endsWith("/")) {
      const index = `${route}index.html`;
      return files.has(index) ? index : undefined;
    }
    const candidates = [route, cleanUrls ? `${route}.html` : route, `${route}/index.html`];
    return candidates.find((candidate) => files.has(candidate));
  }

  return {
    documents: [...files.keys()]
      .filter((file) => file.endsWith(".html"))
      .sort()
      .map((file) => [servedUrl(file), file]),
    async get(url) {
      const target = new URL(url);
      target.hash = "";
      target.search = "";
      // `https://host/base` is the root without its slash.
      const href = `${target.href}/` === root ? root : target.href;
      if (!href.startsWith(root)) {
        return notFound(url);
      }
      const file = findFile(decodePath(href.slice(root.length)));
      const absolute = file === undefined ? undefined : files.get(file);
      if (file === undefined || absolute === undefined) {
        return notFound(url);
      }
      const html = file.endsWith(".html");
      const served = html ? servedUrl(file) : href;
      return { status: 200, url: served, redirected: served !== target.href, html, body: await readFile(absolute) };
    },
  };
}

/**
 * Reads a running site. Requests for URLs under `root` go to `fetchRoot`, so a preview or localhost
 * server can be audited against its production canonicals.
 */
export function liveSource(root: string, fetchRoot: string): Source {
  const cache = new Map<string, Promise<Resource>>();
  // `from` without its slash is the site root too.
  const rebase = (url: string, from: string, to: string) =>
    url.startsWith(from) || `${url}/` === from ? to + url.slice(from.length) : url;

  async function request(url: string): Promise<Resource> {
    let current = rebase(url, root, fetchRoot);
    try {
      for (let hops = 0; hops <= MAX_REDIRECTS; hops += 1) {
        const response = await fetch(current, {
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { "user-agent": "ternaus-site-audit" },
        });
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
          await response.body?.cancel();
          current = new URL(location, current).href;
          continue;
        }
        return {
          status: response.status,
          url: rebase(current, fetchRoot, root),
          redirected: hops > 0,
          html: response.headers.get("content-type")?.includes("text/html") ?? false,
          body: Buffer.from(await response.arrayBuffer()),
          robotsHeader: response.headers.get("x-robots-tag") ?? undefined,
        };
      }
      return { ...notFound(url), status: 0, error: "too many redirects" };
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      return { ...notFound(url), status: 0, error: String(cause) };
    }
  }

  return {
    get(url) {
      const key = url.split("#", 1)[0] ?? url;
      let resource = cache.get(key);
      if (!resource) {
        resource = request(key);
        cache.set(key, resource);
      }
      return resource;
    },
  };
}
