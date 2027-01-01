import { crc32, gunzipSync } from "node:zlib";
import { Parser } from "htmlparser2";

export interface Page {
  titles: string[];
  descriptions: string[];
  canonicals: string[];
  ogImages: string[];
  h1Count: number;
  jsonLd: string[];
  /** `href` of every `<a>` and `<area>`. */
  links: string[];
  /** Anchor targets: every `id`, and `name` on `<a>`. */
  ids: Set<string>;
  noindex: boolean;
  /** Destination of a `<meta http-equiv="refresh">` redirect; such a page is not content. */
  redirect?: string;
  baseHref?: string;
}

/** The sitemap protocol's size limit, and the most the audit reads of any response. */
export const MAX_BODY_BYTES = 50_000_000;

export const ROBOTS_META: readonly string[] = [
  "robots",
  "googlebot",
  "bingbot",
  "msnbot",
  "slurp",
  "yandex",
  "duckduckbot",
  "baiduspider",
  "applebot",
];
// `noindex` or `none` as a directive of its own, optionally after a crawler name; not `max-image-preview:none`.
const NOINDEX = /(?:^|,)\s*(?:(?!max-|unavailable_after)[\w-]+\s*:\s*)?(?:noindex|none)\s*(?=,|$)/i;
export const hasNoindex = (directives: string) => NOINDEX.test(directives);
const REDIRECT_REFRESH = /;\s*url\s*=\s*['"]?([^'"]*)/i;

function readMeta(page: Page, attributes: Record<string, string>, robotsMeta: ReadonlySet<string>): void {
  const name = (attributes.name ?? "").toLowerCase();
  const content = attributes.content ?? "";
  if (name === "description") {
    page.descriptions.push(content.trim());
  } else if (robotsMeta.has(name)) {
    page.noindex ||= hasNoindex(content);
  }
  if (attributes.property === "og:image") {
    page.ogImages.push(content);
  }
  if (attributes["http-equiv"]?.toLowerCase() === "refresh") {
    page.redirect ??= REDIRECT_REFRESH.exec(content)?.[1]?.trim();
  }
}

function readElement(
  page: Page,
  tag: string,
  attributes: Record<string, string>,
  robotsMeta: ReadonlySet<string>,
): void {
  if (attributes.id) {
    page.ids.add(attributes.id);
  }
  if (tag === "a" && attributes.name) {
    page.ids.add(attributes.name);
  }
  if ((tag === "a" || tag === "area") && attributes.href !== undefined) {
    page.links.push(attributes.href.trim());
  } else if (tag === "meta") {
    readMeta(page, attributes, robotsMeta);
  } else if (tag === "link" && attributes.rel?.toLowerCase().split(/\s+/).includes("canonical")) {
    page.canonicals.push(attributes.href ?? "");
  } else if (tag === "base") {
    page.baseHref ??= attributes.href;
  } else if (tag === "h1") {
    page.h1Count += 1;
  }
}

export function parseHtml(html: string, robotsMeta: ReadonlySet<string> = new Set(ROBOTS_META)): Page {
  const page: Page = {
    titles: [],
    descriptions: [],
    canonicals: [],
    ogImages: [],
    h1Count: 0,
    jsonLd: [],
    links: [],
    ids: new Set(),
    noindex: false,
  };
  // `<template>` content is not part of the document, and an SVG `<title>` is not the page title.
  let templates = 0;
  let svgs = 0;
  let capture: "title" | "jsonLd" | undefined;
  let text = "";
  const parser = new Parser({
    onopentag(tag, attributes) {
      if (tag === "template") {
        templates += 1;
      }
      if (templates > 0) {
        return;
      }
      if (tag === "svg") {
        svgs += 1;
      }
      readElement(page, tag, attributes, robotsMeta);
      if (tag === "title" && svgs === 0) {
        capture = "title";
        text = "";
      } else if (tag === "script" && attributes.type?.toLowerCase() === "application/ld+json") {
        capture = "jsonLd";
        text = "";
      }
    },
    ontext(chunk) {
      text += chunk;
    },
    onclosetag(tag) {
      if (tag === "template") {
        templates -= 1;
      } else if (tag === "svg" && templates === 0) {
        svgs -= 1;
      }
      if (capture === "title" && tag === "title") {
        page.titles.push(text.replace(/\s+/g, " ").trim());
        capture = undefined;
      } else if (capture === "jsonLd" && tag === "script") {
        page.jsonLd.push(text);
        capture = undefined;
      }
    },
  });
  parser.end(html);
  return page;
}

export interface Sitemap {
  kind: "urlset" | "sitemapindex";
  locations: string[];
}

export function parseSitemap(body: Buffer): Sitemap | undefined {
  const gzipped = body[0] === 0x1f && body[1] === 0x8b;
  const xml = gzipped ? gunzipSync(body, { maxOutputLength: MAX_BODY_BYTES }) : body;
  let kind: Sitemap["kind"] | undefined;
  const locations: string[] = [];
  const open: string[] = [];
  let text = "";
  const parser = new Parser(
    {
      onopentag(tag) {
        if (open.length === 0 && (tag === "urlset" || tag === "sitemapindex")) {
          kind = tag;
        }
        open.push(tag);
        text = "";
      },
      ontext(chunk) {
        text += chunk;
      },
      onclosetag(tag) {
        open.pop();
        const parent = open.at(-1);
        if (tag === "loc" && (parent === "url" || parent === "sitemap")) {
          locations.push(text.trim());
        }
      },
    },
    { xmlMode: true },
  );
  parser.end(xml.toString("utf8"));
  return kind && { kind, locations };
}

export interface ImageInfo {
  format: "PNG" | "JPEG";
  width: number;
  height: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_END = Buffer.from([0xff, 0xd9]);
const JPEG_SCAN = 0xda;
// Start-of-frame markers carry the size; C4, C8 and CC are tables in the same range.
const NOT_FRAMES = new Set([0xc4, 0xc8, 0xcc]);

/** Undefined for a truncated or damaged file: every chunk up to `IEND` must be whole and match its checksum. */
function readPng(body: Buffer): ImageInfo | undefined {
  let offset = PNG_SIGNATURE.length;
  let size: ImageInfo | undefined;
  let hasData = false;
  while (offset + 12 <= body.length) {
    const end = offset + 8 + body.readUInt32BE(offset);
    if (end + 4 > body.length || crc32(body.subarray(offset + 4, end)) !== body.readUInt32BE(end)) {
      return;
    }
    const type = body.toString("latin1", offset + 4, offset + 8);
    if (type === "IHDR") {
      size = { format: "PNG", width: body.readUInt32BE(offset + 8), height: body.readUInt32BE(offset + 12) };
    } else if (type === "IDAT") {
      hasData = true;
    } else if (type === "IEND") {
      return hasData ? size : undefined;
    }
    offset = end + 4;
  }
}

/** Undefined unless the file has a frame, a scan and the end-of-image marker after it. */
function readJpeg(body: Buffer): ImageInfo | undefined {
  let offset = 2;
  let size: ImageInfo | undefined;
  while (offset + 4 <= body.length && body[offset] === 0xff) {
    const marker = body.readUInt8(offset + 1);
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === JPEG_SCAN) {
      return body.includes(JPEG_END, offset) ? size : undefined;
    }
    if (marker >= 0xc0 && marker <= 0xcf && !NOT_FRAMES.has(marker) && offset + 9 <= body.length) {
      size = { format: "JPEG", height: body.readUInt16BE(offset + 5), width: body.readUInt16BE(offset + 7) };
    }
    offset += 2 + body.readUInt16BE(offset + 2);
  }
}

export function readImage(body: Buffer): ImageInfo | undefined {
  if (body.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    return readPng(body);
  }
  if (body[0] === 0xff && body[1] === 0xd8) {
    return readJpeg(body);
  }
}
