import { type ImageInfo, parseHtml, readImage } from "./parse.js";
import { type Document, describeStatus, type Finding, mapConcurrent, readSitemap, type Site } from "./site.js";
import { liveSource, type Resource } from "./source.js";

export interface Limits {
  titleMax: number;
  descriptionMin: number;
  /** An og:image must be smaller than this. WhatsApp shows no preview from 600 KB. */
  imageMaxBytes: number;
}

export interface CheckContext {
  site: Site;
  limits: Limits;
  /** Live release to compare the candidate with. */
  against?: string;
}

type Failure = Omit<Finding, "check">;
type Check = (context: CheckContext) => Failure[] | Promise<Failure[]>;

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

const isNoindex = (document: Document) =>
  document.page.noindex || /\b(noindex|none)\b/i.test(document.robotsHeader ?? "");

const isContent = (document: Document) => !document.notFoundPage && document.page.redirect === undefined;

/** Pages that search engines should index; metadata rules apply to these. */
const indexable = (site: Site) => site.documents.filter((document) => isContent(document) && !isNoindex(document));

const perPage =
  (messages: (document: Document, context: CheckContext) => string[]): Check =>
  (context) =>
    indexable(context.site).flatMap((document) =>
      messages(document, context).map((message) => ({ url: document.url, message })),
    );

function unique(
  field: "titles" | "descriptions",
  label: string,
  lengthError: (length: number, limits: Limits) => string,
): Check {
  return ({ site, limits }) => {
    const failures: Failure[] = [];
    const seen = new Map<string, string>();
    for (const { url, page } of indexable(site)) {
      const values = page[field];
      const [value] = values;
      if (values.length !== 1 || !value) {
        failures.push({ url, message: `has ${values.filter(Boolean).length === 0 ? "no" : values.length} ${label}` });
        continue;
      }
      const problem = lengthError([...value].length, limits);
      if (problem) {
        failures.push({ url, message: `${problem}: ${value}` });
      }
      const first = seen.get(value);
      if (first) {
        failures.push({ url, message: `has the same ${label} as ${first}` });
      } else {
        seen.set(value, url);
      }
    }
    return failures;
  };
}

const sitemapCheck: Check = async ({ site }) => {
  const failures: Failure[] = [...site.sitemapErrors];
  const redirectPages = new Set(site.documents.filter(({ page }) => page.redirect !== undefined).map(({ url }) => url));
  await mapConcurrent(site.sitemap, async (url) => {
    const resource = await site.get(url);
    let message: string | undefined;
    if (resource.status !== 200) {
      message = `is in the sitemap but answers ${describeStatus(resource)}`;
    } else if (resource.redirected) {
      message = `is in the sitemap but is served at ${resource.url}`;
    } else if (redirectPages.has(url)) {
      message = "is in the sitemap but is a redirect page";
    }
    if (message) {
      failures.push({ url, message });
    }
  });

  // A live site cannot be listed, so its unlisted pages are the ones the listed pages link to.
  const candidates = site.mode === "directory" ? indexable(site) : await linkedPages(site);
  for (const { url } of candidates) {
    if (!site.sitemap.has(url)) {
      failures.push({ url, message: "is an indexable page but is not in the sitemap" });
    }
  }
  return failures;
};

async function linkedPages(site: Site): Promise<Document[]> {
  const urls = new Set<string>();
  for (const document of site.documents) {
    for (const href of document.page.links) {
      const link = resolveLink(site, document, href);
      if (link?.internal && !link.target.includes("?")) {
        urls.add(link.target);
      }
    }
  }
  const pages = await mapConcurrent(urls, async (url) => {
    const resource = await site.get(url);
    if (resource.status !== 200 || !resource.html || resource.redirected) {
      return;
    }
    const page = parseHtml(resource.body.toString("utf8"));
    const document = { url, page, notFoundPage: false, robotsHeader: resource.robotsHeader };
    // A page that names another canonical is a duplicate of it, not a missing entry.
    const ownCanonical = page.canonicals.length === 0 || page.canonicals.includes(url);
    return ownCanonical && isContent(document) && !isNoindex(document) ? document : undefined;
  });
  return pages.filter((document) => document !== undefined);
}

const canonicalCheck = perPage(({ url, page }) => {
  const [canonical] = page.canonicals;
  if (page.canonicals.length !== 1 || !canonical) {
    return [`has ${page.canonicals.length} canonical links`];
  }
  const absolute = URL.canParse(canonical) ? new URL(canonical).href : undefined;
  return absolute === url ? [] : [`canonical is ${canonical}, but the page is served at ${url}`];
});

const h1Check = perPage(({ page }) => (page.h1Count === 1 ? [] : [`has ${page.h1Count} h1 elements`]));

const titleCheck = unique("titles", "title", (length, { titleMax }) =>
  length > titleMax ? `title has ${length} characters, the limit is ${titleMax}` : "",
);

const descriptionCheck = unique("descriptions", "meta description", (length, { descriptionMin }) =>
  length < descriptionMin ? `description has ${length} characters, the minimum is ${descriptionMin}` : "",
);

const jsonLdCheck = perPage(({ page }) =>
  page.jsonLd.flatMap((block) => {
    try {
      JSON.parse(block);
      return [];
    } catch (error) {
      return [`JSON-LD does not parse: ${(error as Error).message}`];
    }
  }),
);

function imageProblem(resource: Resource, maxBytes: number): string | undefined {
  if (resource.status !== 200) {
    return `answers ${describeStatus(resource)}`;
  }
  if (resource.body.length >= maxBytes) {
    return `is ${resource.body.length} bytes, it must be under ${maxBytes}`;
  }
  const image: ImageInfo | undefined = readImage(resource.body);
  if (!image) {
    return "is not a PNG or JPEG";
  }
  if (image.width !== OG_WIDTH || image.height !== OG_HEIGHT) {
    return `is ${image.width}x${image.height}, not ${OG_WIDTH}x${OG_HEIGHT}`;
  }
}

const ogImageCheck: Check = async ({ site, limits }) => {
  // A card on another host, such as a CDN, is read over HTTP in both modes.
  const external = liveSource(site.root, site.root);
  const problems = new Map<string, Promise<string | undefined>>();
  const inspect = async (url: string) => {
    const source = url.startsWith(site.root) ? site : external;
    return imageProblem(await source.get(url), limits.imageMaxBytes);
  };
  const results = await mapConcurrent(indexable(site), async ({ url, page }) => {
    const [image] = page.ogImages;
    if (!image) {
      return { url, message: "has no og:image" };
    }
    if (!/^https?:\/\//i.test(image) || !URL.canParse(image)) {
      return { url, message: `og:image is not an absolute URL: ${image}` };
    }
    const href = new URL(image).href;
    let problem = problems.get(href);
    if (!problem) {
      problem = inspect(href);
      problems.set(href, problem);
    }
    const message = await problem;
    return message ? { url, message: `og:image ${message}: ${image}` } : undefined;
  });
  return results.filter((failure) => failure !== undefined);
};

interface Link {
  /** False for a relative link that leaves the base path. */
  internal: boolean;
  target: string;
  hash: string;
}

/** Undefined for links the audit does not follow: other sites, `mailto:` and ignored pages. */
function resolveLink(site: Site, document: Document, href: string): Link | undefined {
  const base = new URL(document.page.baseHref ?? "", document.url);
  if (!URL.canParse(href, base)) {
    return { internal: false, target: href, hash: "" };
  }
  const url = new URL(href, base);
  const root = new URL(site.root);
  if (url.origin !== root.origin) {
    return;
  }
  const inside = url.pathname.startsWith(root.pathname) || `${url.pathname}/` === root.pathname;
  // An absolute URL to another path of the same host is a link to another site.
  if (!inside && /^([a-z][a-z\d+.-]*:|\/\/)/i.test(href)) {
    return;
  }
  const { hash } = url;
  url.hash = "";
  return site.ignored(url.href) ? undefined : { internal: inside, target: url.href, hash: hash.slice(1) };
}

function hasAnchor(ids: Set<string>, hash: string): boolean {
  // Text fragments (`#:~:text=`) are not element ids.
  const fragment = hash.split(":~:", 1)[0] ?? "";
  let decoded = fragment;
  try {
    decoded = decodeURIComponent(fragment);
  } catch {
    // A literal `%` in an id.
  }
  return fragment === "" || fragment.toLowerCase() === "top" || ids.has(fragment) || ids.has(decoded);
}

/** What a link needs to know about its target. */
interface LinkTarget {
  problem?: string;
  /** Anchors of an HTML target. */
  ids?: Set<string>;
}

async function inspectTarget(site: Site, url: string): Promise<LinkTarget> {
  const resource = await site.get(url);
  if (resource.status !== 200) {
    return { problem: `broken link (${describeStatus(resource)})` };
  }
  return resource.html ? { ids: parseHtml(resource.body.toString("utf8")).ids } : {};
}

const linksCheck: Check = async ({ site }) => {
  // Every page links the navigation, so each target is read once.
  const targets = new Map<string, Promise<LinkTarget>>();
  const links = site.documents.flatMap((document) =>
    [...new Set([...document.page.links, ...(document.page.redirect ? [document.page.redirect] : [])])].map((href) => ({
      document,
      href,
      link: resolveLink(site, document, href),
    })),
  );
  const failures = await mapConcurrent(links, async ({ document, href, link }) => {
    const fail = (message: string) => ({ url: document.url, message: `${message}: ${href}` });
    if (!link) {
      return;
    }
    if (!link.internal) {
      return fail(`link leaves ${site.root}`);
    }
    let target = targets.get(link.target);
    if (!target) {
      target = inspectTarget(site, link.target);
      targets.set(link.target, target);
    }
    const { problem, ids } = await target;
    if (problem) {
      return fail(problem);
    }
    if (ids && !hasAnchor(ids, link.hash)) {
      return fail("dead anchor");
    }
  });
  return failures.filter((failure) => failure !== undefined);
};

const noindexCheck: Check = ({ site }) =>
  site.documents
    .filter((document) => site.sitemap.has(document.url) && isNoindex(document))
    .map(({ url }) => ({ url, message: "is in the sitemap but is noindex" }));

const robotsCheck: Check = async ({ site }) => {
  const url = new URL("robots.txt", site.root).href;
  const resource = await site.get(url);
  if (resource.status !== 200) {
    return [{ url, message: `answers ${describeStatus(resource)}` }];
  }
  const listed = [...resource.body.toString("utf8").matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((match) => match[1]);
  return listed.includes(site.sitemapUrl) ? [] : [{ url, message: `does not list Sitemap: ${site.sitemapUrl}` }];
};

/** Where a visitor of `url` ends up after HTTP and meta-refresh redirects; undefined for a dead end or a loop. */
async function destination(site: Site, url: string): Promise<string | undefined> {
  const seen = new Set<string>();
  let current = url;
  while (!seen.has(current)) {
    seen.add(current);
    const resource = await site.get(current);
    if (resource.status !== 200) {
      return;
    }
    const refresh = resource.html ? parseHtml(resource.body.toString("utf8")).redirect : undefined;
    if (refresh === undefined) {
      return resource.url;
    }
    if (!URL.canParse(refresh, resource.url)) {
      return;
    }
    current = new URL(refresh, resource.url).href;
  }
}

const preflightCheck: Check = async ({ site, against }) => {
  if (!against) {
    return [];
  }
  const live = liveSource(site.root, against);
  const published = await readSitemap(live, site.root, site.sitemapUrl);
  const failures = published.errors.map(({ url, message }) => ({ url, message: `live release: ${message}` }));
  const removed = [...published.urls].filter((url) => !(site.sitemap.has(url) || site.ignored(url)));
  await mapConcurrent(removed, async (url) => {
    const resource = await site.get(url);
    const target = await destination(site, url);
    if (target !== undefined && target !== url && site.sitemap.has(target)) {
      return;
    }
    let state = "does not redirect it to a page of its sitemap";
    if (resource.status !== 200) {
      state = `answers ${describeStatus(resource)}`;
    } else if (target === url) {
      state = "is not in its sitemap";
    }
    failures.push({ url, message: `is published now, but the candidate ${state}` });
  });
  return failures;
};

export const CHECKS: Record<string, Check> = {
  sitemap: sitemapCheck,
  canonical: canonicalCheck,
  h1: h1Check,
  title: titleCheck,
  description: descriptionCheck,
  "og-image": ogImageCheck,
  "json-ld": jsonLdCheck,
  links: linksCheck,
  noindex: noindexCheck,
  robots: robotsCheck,
  preflight: preflightCheck,
};
