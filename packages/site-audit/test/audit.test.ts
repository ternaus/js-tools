import { writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { main } from "../src/cli.js";
import { type AuditOptions, audit } from "../src/index.js";
import {
  BASE,
  build,
  cleanUp,
  type Files,
  jpeg,
  ORIGIN,
  page,
  png,
  ROOT,
  type ServeOptions,
  serve,
  site,
  sitemap,
} from "./fixtures.js";

const servers: (() => void)[] = [];

afterEach(async () => {
  for (const close of servers.splice(0)) {
    close();
  }
  await cleanUp();
});

async function run(files: Files, options: AuditOptions = {}) {
  const dir = await build(files);
  const { failures } = await audit({ dir, origin: ORIGIN, base: BASE, ...options });
  return failures.map(({ check, url, message }) => `${check}: ${url.replace(ROOT, "/")} ${message}`);
}

async function live(files: Files, served?: ServeOptions) {
  const server = await serve(files, served);
  servers.push(server.close);
  return server.url;
}

async function runLive(files: Files, options: AuditOptions = {}, served?: ServeOptions) {
  const url = await live(files, served);
  const { failures } = await audit({ url, origin: ORIGIN, ...options });
  return failures.map(({ check, url: at, message }) => `${check}: ${at.replace(ROOT, "/")} ${message}`);
}

const about = (parts: Parameters<typeof page>[1]) =>
  site({ "about.html": page("about", { body: '<h1>About</h1><h2 id="team">Team</h2>', ...parts }) });

describe("a correct site", () => {
  it("passes from a directory", async () => {
    await expect(run(site())).resolves.toEqual([]);
  });

  it("passes live, audited on another host than its canonical origin", async () => {
    await expect(runLive(site())).resolves.toEqual([]);
  });

  it("passes with a sitemap index", async () => {
    const files = site({
      "sitemap.xml": `<sitemapindex><sitemap><loc>${ROOT}sitemap-1.xml</loc></sitemap></sitemapindex>`,
      "sitemap-1.xml": sitemap([ROOT, `${ROOT}guide/`, `${ROOT}about`]),
    });
    await expect(run(files)).resolves.toEqual([]);
    await expect(runLive(files)).resolves.toEqual([]);
  });

  it("passes on a host that serves directory pages without a slash", async () => {
    const files = site({
      "index.html": page("", { body: '<h1>Home</h1><a href="guide">guide</a><a href="about">about</a>' }),
      "guide/index.html": page("guide", { body: "<h1>Guide</h1>" }),
      "sitemap.xml": sitemap([ROOT, `${ROOT}guide`, `${ROOT}about`]),
    });
    await expect(run(files, { trailingSlash: false })).resolves.toEqual([]);
  });

  it("passes for a site at the root of its host", async () => {
    const dir = await build({
      "index.html": page("", { canonical: `${ORIGIN}/`, image: `${ORIGIN}/card.png`, body: "<h1>Home</h1>" }),
      "card.png": png(),
      "robots.txt": `Sitemap: ${ORIGIN}/sitemap.xml`,
      "sitemap.xml": sitemap([`${ORIGIN}/`]),
    });
    await expect(audit({ dir, origin: ORIGIN })).resolves.toEqual({ pages: 1, failures: [] });
    await writeFile(path.join(dir, "robots.txt"), "User-agent: *");
    const { failures } = await audit({ dir, origin: ORIGIN });
    expect(failures).toEqual([
      { check: "robots", url: `${ORIGIN}/robots.txt`, message: `does not list Sitemap: ${ORIGIN}/sitemap.xml` },
    ]);
  });
});

describe("sitemap", () => {
  const listed = [ROOT, `${ROOT}guide/`, `${ROOT}about`];

  it("reports pages and entries that disagree", async () => {
    const files = site({
      "sitemap.xml": sitemap([...listed, `${ROOT}gone`, `${ROOT}guide`, "https://other.test/", ROOT]),
      "orphan.html": page("orphan"),
    });
    await expect(run(files)).resolves.toEqual([
      "sitemap: /gone is in the sitemap but answers HTTP 404",
      "sitemap: /guide is in the sitemap but is served at https://example.test/docs/guide/",
      "sitemap: /orphan is an indexable page but is not in the sitemap",
      `sitemap: /sitemap.xml lists a URL outside ${ROOT}: https://other.test/`,
      "sitemap: /sitemap.xml lists a URL twice: https://example.test/docs/",
    ]);
  });

  it("reports a linked live page that is not listed", async () => {
    await expect(runLive(site({ "sitemap.xml": sitemap([ROOT, `${ROOT}about`]) }))).resolves.toEqual([
      "sitemap: /guide/ is an indexable page but is not in the sitemap",
    ]);
  });

  it("reports unlisted live pages behind redirects and foreign canonicals", async () => {
    const files = site({
      "index.html": page("", { body: '<h1>Home</h1><a href="guide">g</a><a href="old">o</a><a href="copy">c</a>' }),
      "about.html": page("about", { body: '<h1>About</h1><h2 id="team">Team</h2>' }),
      "new.html": page("new"),
      "copy.html": page("copy", { canonical: `${ROOT}original` }),
      "sitemap.xml": sitemap([ROOT, `${ROOT}about`]),
    });
    const served = { redirects: { old: `${ROOT}new`, other: `${ROOT}new` } };
    await expect(runLive(files, { disable: ["links"] }, served)).resolves.toEqual([
      `sitemap: /copy is linked and names a canonical that is not in the sitemap: ${ROOT}original`,
      "sitemap: /guide/ is an indexable page but is not in the sitemap",
      "sitemap: /new is an indexable page but is not in the sitemap",
    ]);
  });

  it("accepts a linked duplicate of a listed page", async () => {
    const files = site({
      "404.html": undefined,
      "about.html": page("about", { body: '<h1>About</h1><h2 id="team">Team</h2><a href="copy">c</a>' }),
      "copy.html": page("copy", { canonical: `${ROOT}about` }),
    });
    await expect(runLive(files)).resolves.toEqual([]);
  });

  it("reports a shard listed twice and an unreadable one", async () => {
    const index = (...names: string[]) =>
      `<sitemapindex>${names.map((name) => `<sitemap><loc>${ROOT}${name}</loc></sitemap>`).join("")}</sitemapindex>`;
    const files = site({
      "sitemap.xml": index("sitemap-1.xml", "sitemap-1.xml", "sitemap.xml", "broken.xml.gz", "bomb.xml.gz"),
      "sitemap-1.xml": sitemap([ROOT, `${ROOT}guide/`, `${ROOT}about`]),
      "broken.xml.gz": gzipSync(sitemap([ROOT])).subarray(0, 20),
      "bomb.xml.gz": gzipSync(Buffer.alloc(50_000_001)),
    });
    await expect(run(files)).resolves.toEqual([
      expect.stringMatching(/^sitemap: \/bomb.xml.gz sitemap cannot be decompressed: /),
      expect.stringMatching(/^sitemap: \/broken.xml.gz sitemap cannot be decompressed: /),
      `sitemap: /sitemap.xml lists a URL twice: ${ROOT}sitemap-1.xml`,
      `sitemap: /sitemap.xml lists a URL twice: ${ROOT}sitemap.xml`,
    ]);
  });

  it("reports redirect pages listed in the sitemap", async () => {
    const files = site({ "about.html": '<meta http-equiv="refresh" content="0; url=/docs/"><h2 id="team"></h2>' });
    await expect(run(files)).resolves.toEqual(["sitemap: /about is in the sitemap but is a redirect page"]);
  });

  it("reports a missing or empty sitemap", async () => {
    const options = { disable: ["robots"] };
    await expect(run(site({ "sitemap.xml": sitemap([]) }), options)).resolves.toContain(
      "sitemap: /sitemap.xml lists no pages",
    );
    await expect(run(site({ "sitemap.xml": "<html></html>" }), options)).resolves.toContain(
      "sitemap: /sitemap.xml is not a sitemap or sitemap index",
    );
  });
});

describe("page metadata", () => {
  it.each([
    ["a wrong canonical", { canonical: `${ROOT}about/` }, /^canonical: \/about canonical is .*about\/, but/],
    ["a relative canonical", { canonical: "/docs/about" }, /^canonical: \/about canonical is \/docs\/about/],
    ["two h1 elements", { body: '<h1 id="team">A</h1><h1>B</h1>' }, /^h1: \/about has 2 h1 elements$/],
    ["no h1", { body: '<h2 id="team">A</h2>' }, /^h1: \/about has 0 h1 elements$/],
    ["no title", { title: "" }, /^title: \/about has no title$/],
    ["a long title", { title: "x".repeat(71) }, /^title: \/about title has 71 characters, the limit is 70/],
    ["a duplicate title", { title: "Guide home" }, /^title: .* has the same title as /],
    ["a short description", { description: "Short." }, /^description: \/about description has 6 characters/],
    ["no description", { description: "" }, /^description: \/about has no meta description$/],
  ])("reports %s", async (_name, parts, expected) => {
    const failures = await run(about(parts));
    expect(failures.filter((failure) => !failure.startsWith("links:"))).toEqual([expect.stringMatching(expected)]);
  });

  it("ignores template and SVG content", async () => {
    const body = '<h1>About</h1><svg><title>icon</title></svg><template><h1>no</h1></template><p id="team"></p>';
    await expect(run(about({ body }))).resolves.toEqual([]);
  });

  it("takes custom limits", async () => {
    await expect(run(site(), { limits: { titleMax: 9, descriptionMin: 10 } })).resolves.toEqual([
      "title: / title has 10 characters, the limit is 9: Guide home",
      "title: /about title has 11 characters, the limit is 9: Guide about",
      "title: /guide/ title has 12 characters, the limit is 9: Guide guide/",
    ]);
  });

  it("reports JSON-LD that does not parse", async () => {
    const files = about({ head: '<script type="application/ld+json">{oops</script>' });
    await expect(run(files)).resolves.toEqual([expect.stringMatching(/^json-ld: \/about JSON-LD does not parse/)]);
  });
});

describe("og-image", () => {
  it("accepts a JPEG", async () => {
    await expect(run(site({ "card.png": jpeg() }))).resolves.toEqual([]);
  });

  it.each([
    ["a missing file", undefined, "answers HTTP 404"],
    ["a wrong size", png(1200, 600), "is 1200x600, not 1200x630"],
    ["a wrong JPEG size", jpeg(600, 315), "is 600x315, not 1200x630"],
    ["a heavy file", png(1200, 630, 600_000), "is 600000 bytes, it must be under 600000"],
    ["another format", "GIF89a", "is not a complete PNG or JPEG"],
    ["a truncated PNG", png().subarray(0, -20), "is not a complete PNG or JPEG"],
    ["a damaged PNG", Buffer.from(png()).fill(0xaa, 45, 50), "is not a complete PNG or JPEG"],
    ["a truncated JPEG", jpeg().subarray(0, -20), "is not a complete PNG or JPEG"],
  ])("reports %s on every page that uses it", async (_name, card, problem) => {
    const failures = await run(site({ "card.png": card }));
    expect(failures).toHaveLength(3);
    expect(failures[0]).toBe(`og-image: / og:image ${problem}: ${ROOT}card.png`);
  });

  it("reports a missing or relative og:image", async () => {
    await expect(run(about({ image: "/docs/card.png" }))).resolves.toEqual([
      "og-image: /about og:image is not an absolute URL: /docs/card.png",
    ]);
    await expect(run(about({ image: "" }))).resolves.toEqual(["og-image: /about has no og:image"]);
  });

  it("reads a card hosted elsewhere", async () => {
    const cdn = await live(site({ "card.png": png(10, 10) }));
    await expect(runLive(about({ image: `${cdn}card.png` }))).resolves.toEqual([
      `og-image: /about og:image is 10x10, not 1200x630: ${cdn}card.png`,
    ]);
  });

  it("does not request a private address that a page of a public site names", async () => {
    await expect(run(about({ image: "http://127.0.0.1:1/card.png" }))).resolves.toEqual([
      expect.stringContaining("127.0.0.1 is a private address"),
    ]);
    await expect(run(about({ image: "http://[::1]:1/card.png" }))).resolves.toEqual([
      expect.stringContaining("[::1] is a private address"),
    ]);
  });
});

describe("links", () => {
  const body = (links: string) => `<h1>About</h1><h2 id="team">Team</h2>${links}`;

  it("resolves the forms a static host serves", async () => {
    const links = [
      "guide",
      "guide/",
      "guide/index.html",
      "about.html",
      "/docs",
      "#top",
      "#",
      "#:~:text=Team",
      "card.png",
      "mailto:a@example.test",
      "https://other.test/missing",
      `${ORIGIN}/another-site/`,
    ];
    const files = about({ body: body(links.map((href) => `<a href="${href}">x</a>`).join("")) });
    await expect(run(files)).resolves.toEqual([]);
    await expect(runLive(files)).resolves.toEqual([]);
  });

  it("reports broken links, dead anchors and links that leave the base path", async () => {
    const links = '<a href="missing">a</a><a href="About">b</a><a href="guide/#none">c</a><a href="/about">d</a>';
    const expected = [
      "links: /about broken link (HTTP 404): missing",
      "links: /about broken link (HTTP 404): About",
      "links: /about dead anchor: guide/#none",
      `links: /about link leaves ${ROOT}: /about`,
    ];
    await expect(run(about({ body: body(links) }))).resolves.toEqual(expected);
    await expect(runLive(about({ body: body(links) }))).resolves.toEqual(expected);
  });

  it("ignores a base href that does not parse", async () => {
    const files = about({ head: '<base href="http://[">', body: body('<a href="guide/">x</a><a href="none">x</a>') });
    await expect(run(files)).resolves.toEqual(["links: /about broken link (HTTP 404): none"]);
  });

  it("checks the fragment a redirect leads to, on the audited server", async () => {
    const files = about({
      body: body('<a href="moved#gone">a</a><a href="lost">b</a><a href="kept#team">c</a><a href="kept#no">d</a>'),
    });
    const redirects = { moved: `${ROOT}about#team`, lost: "about#none", kept: `${ROOT}about` };
    await expect(runLive(files, {}, { redirects })).resolves.toEqual([
      "links: /about dead anchor: lost",
      "links: /about dead anchor: kept#no",
    ]);
  });

  it("reports a page over the size limit, and accepts a link to a large file", async () => {
    const large = Buffer.alloc(50_000_001);
    const files = about({ body: body('<a href="model.bin">a</a><a href="huge.html">b</a>') });
    await expect(runLive({ ...files, "model.bin": large, "huge.html": large })).resolves.toEqual([
      "links: /about broken link (request failed (page is over 50000000 bytes)): huge.html",
    ]);
    await expect(runLive({ ...files, "card.png": large, "model.bin": "", "huge.html": "" })).resolves.toContain(
      `og-image: /about og:image is over 50000000 bytes, it must be under 600000: ${ROOT}card.png`,
    );
    // Two audits that each move 50 MB take longer than the default on Windows runners.
  }, 30_000);

  it("checks links on the 404 page", async () => {
    await expect(run(site({ "404.html": '<a href="/docs/gone">x</a>' }))).resolves.toEqual([
      "links: /404 broken link (HTTP 404): /docs/gone",
    ]);
  });

  it("reports a redirect page that leads nowhere", async () => {
    const files = site({ "moved.html": '<meta http-equiv="refresh" content="0; url=/docs/gone">' });
    await expect(run(files)).resolves.toEqual(["links: /moved broken link (HTTP 404): /docs/gone"]);
  });

  it("decodes anchors and paths", async () => {
    const files = site({
      "404.html": '<a href="/docs/%D0%B0%20b#%D1%8F">x</a>',
      "а b.html": '<meta name="robots" content="noindex"><p id="я"></p>',
    });
    await expect(run(files)).resolves.toEqual([]);
  });
});

describe("noindex and robots", () => {
  it("reports noindex on a listed page", async () => {
    const files = about({ head: '<meta name="robots" content="noindex, follow">' });
    await expect(run(files)).resolves.toEqual(["noindex: /about is in the sitemap but is noindex"]);
  });

  it("allows noindex on an unlisted page", async () => {
    const files = site({ "draft.html": '<meta name="robots" content="noindex">' });
    await expect(run(files)).resolves.toEqual([]);
  });

  it("reads X-Robots-Tag of any listed resource", async () => {
    const files = site({ "sitemap.xml": sitemap([ROOT, `${ROOT}guide/`, `${ROOT}about`, `${ROOT}card.png`]) });
    const tag = (value: string) => ({ headers: { "card.png": { "x-robots-tag": value } } });
    await expect(runLive(files, {}, tag("otherbot: noindex, nofollow"))).resolves.toEqual([
      "noindex: /card.png is in the sitemap but is noindex",
    ]);
    await expect(runLive(files, {}, tag("max-image-preview:none, max-snippet: 0"))).resolves.toEqual([]);
  });

  it("reads robots meta tags of search crawlers", async () => {
    const files = about({ head: '<meta name="bingbot" content="none">' });
    await expect(run(files)).resolves.toEqual(["noindex: /about is in the sitemap but is noindex"]);
  });

  it("reads HTML whatever the case of its content type", async () => {
    const files = about({ body: '<h2 id="team">Team</h2>' });
    const headers = { "about.html": { "content-type": "Text/HTML; Charset=UTF-8" } };
    await expect(runLive(files, {}, { headers })).resolves.toEqual(["h1: /about has 0 h1 elements"]);
  });

  it("reports robots.txt without the sitemap", async () => {
    await expect(runLive(site(), {}, { robots: "User-agent: *" })).resolves.toEqual([
      `robots: ${ORIGIN}/robots.txt does not list Sitemap: ${ROOT}sitemap.xml`,
    ]);
    await expect(runLive(site(), {}, { robots: "" })).resolves.toEqual([
      `robots: ${ORIGIN}/robots.txt answers HTTP 404`,
    ]);
  });

  it("leaves robots.txt to the host for a build under a base path", async () => {
    await expect(run(site({ "robots.txt": undefined }))).resolves.toEqual([]);
  });
});

describe("preflight", () => {
  const release = () => site({ "old.html": page("old"), "sitemap.xml": sitemap([ROOT, `${ROOT}old`]) });

  it("reports published pages that the candidate drops", async () => {
    await expect(run(site(), { against: await live(release()) })).resolves.toEqual([
      "preflight: /old is published now, but the candidate answers HTTP 404",
    ]);
    const unlisted = site({ "old.html": page("old", { head: '<meta name="robots" content="noindex">' }) });
    await expect(run(unlisted, { against: await live(release()) })).resolves.toEqual([
      "preflight: /old is published now, but the candidate is not in its sitemap",
    ]);
  });

  it("accepts kept, redirected and ignored pages", async () => {
    const against = await live(release());
    const moved = site({ "old.html": '<meta http-equiv="refresh" content="0; url=/docs/about">' });
    await expect(run(moved, { against })).resolves.toEqual([]);
    await expect(run(site(), { against, ignore: ["old"] })).resolves.toEqual([]);
  });

  it.each([
    ["a missing page", "missing"],
    ["itself", "old"],
    ["an unlisted page", "404"],
  ])("rejects a redirect page that leads to %s", async (_name, destination) => {
    const moved = site({ "old.html": `<meta http-equiv="refresh" content="0; url='/docs/${destination}'">` });
    const failures = await run(moved, { against: await live(release()) });
    expect(failures).toContain(
      "preflight: /old is published now, but the candidate does not redirect it to a page of its sitemap",
    );
  });

  it("fails when the live release cannot be read", async () => {
    const against = await live({});
    await expect(run(site(), { against })).resolves.toEqual([
      "preflight: /sitemap.xml live release: sitemap answers HTTP 404",
    ]);
  });
});

describe("configuration", () => {
  it("skips ignored pages and disabled checks", async () => {
    const files = site({ "google123.html": "google-site-verification", "card.png": "" });
    await expect(run(files, { ignore: ["google*"], disable: ["og-image"] })).resolves.toEqual([]);
  });

  it("rejects unknown names", async () => {
    await expect(run(site(), { disable: ["h2"] })).rejects.toThrow('Unknown check "h2"');
    await expect(run(site(), { ignored: [] } as AuditOptions)).rejects.toThrow('Unknown option "ignored"');
    await expect(run(site(), { limits: { titleMin: 1 } as object })).rejects.toThrow('Unknown limit "titleMin"');
  });

  it("runs extra checks and reports the ones that throw", async () => {
    const checks: AuditOptions["checks"] = [
      { name: "count", run: ({ documents }) => [`${documents.length} pages`] },
      {
        name: "broken",
        run: () => {
          throw new Error("boom");
        },
      },
    ];
    await expect(run(site(), { checks })).resolves.toEqual(["count: / 4 pages", "broken: / check threw: boom"]);
  });

  it("escapes control characters that a page puts in a failure", async () => {
    const dir = await build(about({ body: '<h1>About</h1><p id="team"></p><a href="x&#10;y&#27;[2J">x</a>' }));
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    await expect(main([dir, "--origin", ORIGIN, "--base", BASE])).resolves.toBe(1);
    expect(stderr).toHaveBeenLastCalledWith(
      `links: ${ROOT}about broken link (HTTP 404): x\\u000ay\\u001b[2J\n1 failure(s) on 4 pages\n`,
    );
    vi.restoreAllMocks();
  });

  it("reads a config file with its checks module, and sets the exit code", async () => {
    const dir = await build(site());
    const project = await build({
      "audit.json": JSON.stringify({ dir, origin: ORIGIN, base: BASE, checks: "checks.mjs" }),
      "checks.mjs": 'export default [{ name: "promo", run: () => [{ url: "u", message: "no promotion" }] }];',
    });
    const config = path.join(project, "audit.json");
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);

    await expect(main(["--config", config])).resolves.toBe(1);
    expect(stderr).toHaveBeenLastCalledWith("promo: u no promotion\n1 failure(s) on 4 pages\n");
    await expect(main(["--config", config, "--disable", "promo"])).resolves.toBe(0);
    expect(stdout).toHaveBeenLastCalledWith("Audited 4 pages: no failures\n");
    await writeFile(config, "{}");
    await expect(main(["--config", config])).resolves.toBe(2);
    await expect(main([path.join(project, "none"), "--origin", ORIGIN])).resolves.toBe(2);
    await expect(main(["--help"])).resolves.toBe(0);
    vi.restoreAllMocks();
  });
});

describe("options for real sites", () => {
  it("keeps the characters a host serves literally in a route", async () => {
    const files = site({
      "p/@scope/a,b/index.html": page("p/@scope/a,b/"),
      "sitemap.xml": sitemap([ROOT, `${ROOT}guide/`, `${ROOT}about`, `${ROOT}p/@scope/a,b/`]),
    });
    await expect(run(files)).resolves.toEqual([]);
  });

  it("encodes the characters a URL would trim or rewrite", async () => {
    // Windows reads a backslash as a path separator, so a file name cannot hold one there.
    const names: Record<string, string> = { "space ": "space%20" };
    if (process.platform !== "win32") {
      names["back\\slash"] = "back%5Cslash";
    }
    const routes = Object.values(names);
    const files = site({
      ...Object.fromEntries(Object.entries(names).map(([name, route]) => [`${name}.html`, page(route)])),
      "sitemap.xml": sitemap([ROOT, `${ROOT}guide/`, `${ROOT}about`, ...routes.map((route) => ROOT + route)]),
    });
    await expect(run(files)).resolves.toEqual([]);
  });

  it("does not audit ownership files", async () => {
    const files = site({ "yandex_0123456789abcdef.html": "<html><body>Verification</body></html>" });
    await expect(run(files)).resolves.toEqual([]);
  });

  it("applies the size limit to a directory", async () => {
    const files = site({ "sitemap.xml": Buffer.alloc(50_000_001) });
    await expect(run(files, { disable: ["robots"] })).resolves.toContain(
      "sitemap: /sitemap.xml sitemap is over 50000000 bytes",
    );
  });

  it("overrides title and description limits for matching pages", async () => {
    const files = about({ description: "x".repeat(40) });
    await expect(run(files, { overrides: [{ pages: ["about"], limits: { descriptionMin: 40 } }] })).resolves.toEqual(
      [],
    );
    await expect(run(files, { overrides: [{ pages: ["guide/"], limits: { descriptionMin: 40 } }] })).resolves.toEqual([
      expect.stringContaining("the minimum is 90"),
    ]);
    await expect(run(files, { overrides: [{ pages: [], limits: { imageMaxBytes: 1 } as object }] })).rejects.toThrow(
      'Unknown override limit "imageMaxBytes"',
    );
  });

  it("does not check anchors that JavaScript handles", async () => {
    const files = about({ body: '<h1>About</h1><h2 id="team">Team</h2><a href="guide/#place">place</a>' });
    await expect(run(files)).resolves.toEqual(["links: /about dead anchor: guide/#place"]);
    await expect(run(files, { hashRoutes: ["guide/"] })).resolves.toEqual([]);
    // The link names the slashless URL, which the host redirects to the page.
    const redirected = about({ body: '<h1>About</h1><h2 id="team">Team</h2><a href="guide#place">place</a>' });
    await expect(run(redirected, { hashRoutes: ["guide/"] })).resolves.toEqual([]);
  });

  it("does not read images produced at request time", async () => {
    const files = about({ image: `${ROOT}og/about.png` });
    await expect(run(files)).resolves.toEqual([expect.stringContaining("answers HTTP 404")]);
    await expect(run(files, { ignoreImages: ["og/**"] })).resolves.toEqual([]);
  });

  it("counts only the chosen robots meta names", async () => {
    const files = about({ head: '<meta name="googlebot" content="noindex">' });
    await expect(run(files)).resolves.toEqual(["noindex: /about is in the sitemap but is noindex"]);
    await expect(run(files, { robotsMeta: ["robots"] })).resolves.toEqual([]);
  });
});
