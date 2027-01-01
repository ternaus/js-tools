import { gunzipSync } from "node:zlib";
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

const NOINDEX = /\b(noindex|none)\b/i;
const REDIRECT_REFRESH = /;\s*url\s*=\s*['"]?([^'"]*)/i;

function readMeta(page: Page, attributes: Record<string, string>): void {
  const name = (attributes.name ?? "").toLowerCase();
  const content = attributes.content ?? "";
  if (name === "description") {
    page.descriptions.push(content.trim());
  } else if (name === "robots" || name === "googlebot") {
    page.noindex ||= NOINDEX.test(content);
  }
  if (attributes.property === "og:image") {
    page.ogImages.push(content);
  }
  if (attributes["http-equiv"]?.toLowerCase() === "refresh") {
    page.redirect ??= REDIRECT_REFRESH.exec(content)?.[1]?.trim();
  }
}

function readElement(page: Page, tag: string, attributes: Record<string, string>): void {
  if (attributes.id) {
    page.ids.add(attributes.id);
  }
  if (tag === "a" && attributes.name) {
    page.ids.add(attributes.name);
  }
  if ((tag === "a" || tag === "area") && attributes.href !== undefined) {
    page.links.push(attributes.href.trim());
  } else if (tag === "meta") {
    readMeta(page, attributes);
  } else if (tag === "link" && attributes.rel?.toLowerCase().split(/\s+/).includes("canonical")) {
    page.canonicals.push(attributes.href ?? "");
  } else if (tag === "base") {
    page.baseHref ??= attributes.href;
  } else if (tag === "h1") {
    page.h1Count += 1;
  }
}

export function parseHtml(html: string): Page {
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
      readElement(page, tag, attributes);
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
  const xml = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body;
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
// Start-of-frame markers carry the size; C4, C8 and CC are tables in the same range.
const NOT_FRAMES = new Set([0xc4, 0xc8, 0xcc]);

export function readImage(body: Buffer): ImageInfo | undefined {
  if (body.length >= 24 && body.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { format: "PNG", width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
  }
  if (body[0] !== 0xff || body[1] !== 0xd8) {
    return;
  }
  let offset = 2;
  while (offset + 9 <= body.length && body[offset] === 0xff) {
    const marker = body.readUInt8(offset + 1);
    if (marker === 0xff) {
      offset += 1;
    } else if (marker >= 0xc0 && marker <= 0xcf && !NOT_FRAMES.has(marker)) {
      return { format: "JPEG", height: body.readUInt16BE(offset + 5), width: body.readUInt16BE(offset + 7) };
    } else {
      offset += 2 + body.readUInt16BE(offset + 2);
    }
  }
}
