import { hasNoindex, type ImageInfo, MAX_BODY_BYTES, parseHtml, readImage } from "./parse.js";
import { type Document, describeStatus, type Finding, mapConcurrent, readSitemap, type Site } from "./site.js";
import { liveSource, type Resource } from "./source.js";

export interface Limits {
  titleMax: number;
  descriptionMin: number;
  /** An og:image must be smaller than this. WhatsApp shows no preview from 600 KB. */
  imageMaxBytes: number;
}

export type PageLimits = Partial<Pick<Limits, "titleMax" | "descriptionMin">>;

export interface CheckContext {
  site: Site;
  limits: Limits;
  /** The limits of one page, with the overrides that match it. */
  limitsFor(url: string): Limits;
  /** Live release to compare the candidate with. */
  against?: string;
}

type Failure = Omit<Finding, "check">;
type Check = (context: CheckContext) => Failure[] | Promise<Failure[]>;

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

const isNoindex = (document: Document) => document.page.noindex || hasNoindex(document.robotsHeader ?? "");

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
  return ({ site, limitsFor }) => {
    const failures: Failure[] = [];
    const seen = new Map<string, string>();
    for (const { url, page } of indexable(site)) {
      const values = page[field];
      const [value] = values;
      if (values.length !== 1 || !value) {
        failures.push({ url, message: `has ${values.filter(Boolean).length === 0 ? "no" : values.length} ${label}` });
        continue;
      }
      const problem = lengthError([...value].length, limitsFor(url));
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
  if (site.mode === "live") {
    return [...failures, ...(await unlistedLinkedPages(site))];
  }
  for (const { url } of indexable(site)) {
    if (!site.sitemap.has(url)) {
      failures.push({ url, message: NOT_LISTED });
    }
  }
  return failures;
};

const NOT_LISTED = "is an indexable page but is not in the sitemap";

async function unlistedLinkedPages(site: Site): Promise<Failure[]> {
  const urls = new Set<string>();
  for (const document of site.documents) {
    for (const href of document.page.links) {
      const link = resolveLink(site, document, href);
      if (link?.internal && !link.target.includes("?")) {
        urls.add(link.target);
      }
    }
  }
  // Keyed by the served URL: several links may redirect to one page.
  const failures = new Map<string, Failure>();
  await mapConcurrent(urls, async (link) => {
    const resource = await site.get(link);
    const { url } = resource;
    const inside = url.startsWith(site.root) && !url.includes("?");
    if (resource.status !== 200 || !resource.html || !inside || site.sitemap.has(url) || site.ignored(url)) {
      return;
    }
    const page = site.parse(resource.body.toString("utf8"));
    const document = { url, page, notFoundPage: false, robotsHeader: resource.robotsHeader };
    if (!isContent(document) || isNoindex(document)) {
      return;
    }
    const canonicals = page.canonicals.map((href) => (URL.canParse(href) ? new URL(href).href : href));
    if (canonicals.length === 0 || canonicals.includes(url)) {
      failures.set(url, { url, message: NOT_LISTED });
    } else if (!canonicals.some((canonical) => site.sitemap.has(canonical))) {
      // Only a duplicate of a listed page may stay out of the sitemap.
      failures.set(url, { url, message: `is linked and names a canonical that is not in the sitemap: ${canonicals}` });
    }
  });
  return [...failures.values()];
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
  if (resource.oversized) {
    return `is over ${MAX_BODY_BYTES} bytes, it must be under ${maxBytes}`;
  }
  if (resource.body.length >= maxBytes) {
    return `is ${resource.body.length} bytes, it must be under ${maxBytes}`;
  }
  const image: ImageInfo | undefined = readImage(resource.body);
  if (!image) {
    return "is not a complete PNG or JPEG";
  }
  if (image.width !== OG_WIDTH || image.height !== OG_HEIGHT) {
    return `is ${image.width}x${image.height}, not ${OG_WIDTH}x${OG_HEIGHT}`;
  }
}

const ogImageCheck: Check = async ({ site, limits }) => {
  const problems = new Map<string, Promise<string | undefined>>();
  const inspect = async (url: string) => {
    // A card on another host, such as a CDN, is read over HTTP in both modes.
    const read = url.startsWith(site.root) ? site.get : site.external;
    return imageProblem(await read(url), limits.imageMaxBytes);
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
    if (site.ignoredImage(href)) {
      return;
    }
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
  // Browsers ignore a `<base href>` they cannot parse.
  const { baseHref = "" } = document.page;
  const base = URL.canParse(baseHref, document.url) ? new URL(baseHref, document.url) : new URL(document.url);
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
  /** Served URL of the target, after redirects. */
  url?: string;
  /** Anchors of an HTML target. */
  ids?: Set<string>;
  /** Fragment set by a redirect on the way to the target. */
  fragment?: string;
}

async function inspectTarget(site: Site, url: string): Promise<LinkTarget> {
  const resource = await site.get(url);
  if (resource.status !== 200) {
    return { problem: `broken link (${describeStatus(resource)})` };
  }
  return resource.html
    ? { url: resource.url, ids: parseHtml(resource.body.toString("utf8")).ids, fragment: resource.fragment }
    : {};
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
    const { problem, url, ids, fragment } = await target;
    if (problem) {
      return fail(problem);
    }
    if (url && ids && !site.hashRoute(url) && !hasAnchor(ids, fragment ?? link.hash)) {
      return fail("dead anchor");
    }
  });
  return failures.filter((failure) => failure !== undefined);
};

const noindexCheck: Check = async ({ site }) => {
  const tagged = new Set(site.documents.filter(({ page }) => page.noindex).map(({ url }) => url));
  // Any resource in the sitemap, such as a PDF, can be kept out of the index by its header.
  const failures = await mapConcurrent(site.sitemap, async (url) => {
    const resource = await site.get(url);
    const noindex = tagged.has(url) || (resource.status === 200 && hasNoindex(resource.robotsHeader ?? ""));
    return noindex ? { url, message: "is in the sitemap but is noindex" } : undefined;
  });
  return failures.filter((failure) => failure !== undefined);
};

const robotsCheck: Check = async ({ site }) => {
  const resource = await site.robots();
  if (!resource) {
    return [];
  }
  const url = new URL("/robots.txt", site.root).href;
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
