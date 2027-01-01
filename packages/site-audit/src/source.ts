import { lookup } from "node:dns/promises";
import { readdir, readFile, stat } from "node:fs/promises";
import { BlockList, isIP, isIPv6 } from "node:net";
import path from "node:path";
import { MAX_BODY_BYTES } from "./parse.js";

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
  /** Fragment that an HTTP redirect put on the destination; it replaces the one the link had. */
  fragment?: string;
  /** The body is larger than `MAX_BODY_BYTES` and was not read. */
  oversized?: boolean;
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
    // `@`, `:` or `,` stay literal, as hosts serve them. These characters `new URL` would read as syntax,
    // turn into `/` or trim.
    return new URL(root + route.replace(/[%?#\\\s\p{Cc}]/gu, encodeURIComponent)).href;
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
      const oversized = (await stat(absolute)).size > MAX_BODY_BYTES;
      if (oversized && html) {
        return { ...notFound(url), status: 0, error: `page is over ${MAX_BODY_BYTES} bytes` };
      }
      const body = oversized ? Buffer.alloc(0) : await readFile(absolute);
      return { status: 200, url: served, redirected: served !== target.href, html, body, oversized };
    },
  };
}

const privateAddresses = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
] as const) {
  privateAddresses.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 127],
  ["fc00::", 7],
  ["fe80::", 10],
] as const) {
  privateAddresses.addSubnet(network, prefix, "ipv6");
}

async function isPrivate(hostname: string): Promise<boolean> {
  const host = hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map(({ address }) => address);
  return addresses.some((address) => privateAddresses.check(address, isIPv6(address) ? "ipv6" : "ipv4"));
}

/** Undefined when the body is larger than the audit reads. */
async function readBody(response: Response): Promise<Buffer | undefined> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of response.body ?? []) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) {
      return;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Reads a running site. Requests for URLs under `root` go to `fetchRoot`, so a preview or localhost
 * server can be audited against its production canonicals. Pages name URLs of their own, so a request
 * that leaves the audited hosts must go to a public address.
 */
export function liveSource(root: string, fetchRoot: string): Source {
  const cache = new Map<string, Promise<Resource>>();
  // `from` without its slash is the site root too.
  const rebase = (url: string, from: string, to: string) =>
    url.startsWith(from) || `${url}/` === from ? to + url.slice(from.length) : url;

  const ownHosts = new Set([new URL(root).hostname, new URL(fetchRoot).hostname]);
  // A redirect to the canonical origin stays on the server being audited.
  const onFetchRoot = (url: string) => (url.startsWith(fetchRoot) ? url : rebase(url, root, fetchRoot));

  async function request(url: string): Promise<Resource> {
    let current = rebase(url, root, fetchRoot);
    let fragment: string | undefined;
    try {
      for (let hops = 0; hops <= MAX_REDIRECTS; hops += 1) {
        const { hostname } = new URL(current);
        if (!ownHosts.has(hostname) && (await isPrivate(hostname))) {
          return { ...notFound(url), status: 0, error: `${hostname} is a private address` };
        }
        const response = await fetch(current, {
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { "user-agent": "ternaus-site-audit" },
        });
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
          await response.body?.cancel();
          const next = new URL(location, current);
          fragment = next.hash.slice(1) || fragment;
          next.hash = "";
          current = onFetchRoot(next.href);
          continue;
        }
        const html = response.headers.get("content-type")?.toLowerCase().includes("text/html") ?? false;
        const body = await readBody(response);
        if (!body && html) {
          return { ...notFound(url), status: 0, error: `page is over ${MAX_BODY_BYTES} bytes` };
        }
        return {
          status: response.status,
          url: rebase(current, fetchRoot, root),
          redirected: hops > 0,
          html,
          body: body ?? Buffer.alloc(0),
          robotsHeader: response.headers.get("x-robots-tag") ?? undefined,
          fragment,
          oversized: !body,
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
