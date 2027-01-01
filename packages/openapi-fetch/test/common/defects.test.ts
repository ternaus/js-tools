import { describe, expect, it, vi } from "vitest";
import { createQuerySerializer, defaultBodySerializer } from "../../src/index.js";
import { createObservedClient } from "../helpers.js";

type paths = {
  "/a": { get: { responses: { 200: { content: { "application/json": string } } } } };
  "/a/{id}": {
    get: { parameters: { path: { id: string } }; responses: { 200: { content: { "application/json": string } } } };
  };
  "/form": {
    post: {
      requestBody: { content: { "application/json": unknown } };
      responses: { 200: { content: { "application/json": string } } };
    };
  };
};

async function observe(
  send: (client: ReturnType<typeof createObservedClient<paths>>) => Promise<unknown>,
  options: Parameters<typeof createObservedClient>[0] = {},
) {
  const seen: Request[] = [];
  const client = createObservedClient<paths>(options, async (request) => {
    seen.push(request.clone());
    return Response.json("ok");
  });
  await send(client);
  return seen[0] as Request;
}

describe("tuple-array headers", () => {
  it("keeps names and repeated values", async () => {
    const request = await observe(
      (client) =>
        client.GET("/a", {
          headers: [
            ["Authorization", "Bearer t"],
            ["X-Tag", "a"],
            ["X-Tag", "b"],
          ],
        }),
      { headers: [["X-Api-Key", "k"]] },
    );
    expect(request.headers.get("Authorization")).toBe("Bearer t");
    expect(request.headers.get("X-Api-Key")).toBe("k");
    expect(request.headers.get("X-Tag")).toBe("a, b");
    expect(request.headers.get("0")).toBeNull();
  });
});

describe("form-urlencoded body", () => {
  it("omits null and undefined, repeats arrays and sends objects as JSON", async () => {
    const request = await observe((client) =>
      client.POST("/form", {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: { a: "1", b: undefined, c: null, tags: ["x", null, "y"], o: { k: 1 }, at: new Date(0) },
      }),
    );
    expect([...new URLSearchParams(await request.text())]).toEqual([
      ["a", "1"],
      ["tags", "x"],
      ["tags", "y"],
      ["o", '{"k":1}'],
      ["at", "1970-01-01T00:00:00.000Z"],
    ]);
  });

  it("applies the same rules to [name, value] pairs", () => {
    const headers = { "Content-Type": "application/x-www-form-urlencoded" };
    const pairs = [
      ["a", null],
      ["o", { k: 1 }],
      ["t", ["x", undefined]],
    ];
    expect(defaultBodySerializer(pairs, headers)).toBe("o=%7B%22k%22%3A1%7D&t=x");
  });

  it("sends an object with a non-function toJSON as JSON", () => {
    const headers = { "Content-Type": "application/x-www-form-urlencoded" };
    const body = { o: { toJSON: "literal" } };
    expect(defaultBodySerializer(body, headers)).toBe(String(new URLSearchParams({ o: '{"toJSON":"literal"}' })));
  });
});

describe("bodies that fetch encodes itself", () => {
  it("sends URLSearchParams as a form", async () => {
    const request = await observe((client) => client.POST("/form", { body: new URLSearchParams({ a: "1" }) }));
    expect(request.headers.get("Content-Type")).toContain("application/x-www-form-urlencoded");
    expect(await request.text()).toBe("a=1");
  });

  it.each([new TextEncoder().encode("hi"), new TextEncoder().encode("hi").buffer])(
    "sends binary data without a JSON Content-Type",
    async (body) => {
      const request = await observe((client) => client.POST("/form", { body }));
      expect(request.headers.get("Content-Type")).toBeNull();
      expect(await request.text()).toBe("hi");
    },
  );
});

describe("serialized body types", () => {
  it("keeps the JSON Content-Type when a custom serializer encodes an object to bytes", async () => {
    const request = await observe((client) =>
      client.POST("/form", {
        body: { a: 1 },
        bodySerializer: (body) => new TextEncoder().encode(JSON.stringify(body)),
      }),
    );
    expect(request.headers.get("Content-Type")).toBe("application/json");
  });

  it("adds no Content-Type to a Blob from a custom serializer", async () => {
    const request = await observe((client) =>
      client.POST("/form", { body: {}, bodySerializer: () => new Blob(["x"]) }),
    );
    expect(request.headers.get("Content-Type")).toBeNull();
  });

  it("serializes JSON where ReadableStream does not exist", () => {
    vi.stubGlobal("ReadableStream", undefined);
    try {
      expect(defaultBodySerializer({ a: 1 })).toBe('{"a":1}');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("streams a ReadableStream body", async () => {
    const body = new Blob(["hi"]).stream();
    const request = await observe((client) => client.POST("/form", { body, duplex: "half" }));
    expect(await request.text()).toBe("hi");
  });
});

describe("query strings", () => {
  it("has no empty segments", () => {
    const serialize = createQuerySerializer();
    expect(serialize({ a: 1, f: {}, g: { k: undefined }, t: ["x", undefined, "y"], u: [null], z: 2 })).toBe(
      "a=1&t=x&t=y&z=2",
    );
  });

  it("omits empty values with explode: false", () => {
    const serialize = createQuerySerializer({
      array: { style: "form", explode: false },
      object: { style: "form", explode: false },
    });
    expect(serialize({ f: {}, t: [undefined], u: ["x", undefined], o: { k: null, j: 1 } })).toBe("u=x&o=j,1");
  });
});

describe("dot segments", () => {
  it.each(["/a/../{id}", "/a/%2e/{id}"])("rejects a literal one in the endpoint path %s", async (path) => {
    const client = createObservedClient({}, async () => Response.json("ok"));
    await expect(client.GET(path as never, { params: { path: { id: "1" } } } as never)).rejects.toThrow("dot segment");
  });

  it.each(["./api", "../api", "https://api.example/./v1"])("allows them in baseUrl %s", async (baseUrl) => {
    const urls: string[] = [];
    const record = (url: string) => {
      urls.push(url);
      return Response.json("ok");
    };
    const client = createObservedClient<paths>(
      { baseUrl, relativeFetch: async (url) => record(url) },
      async (request) => record(request.url),
    );
    await client.GET("/a/{id}", { params: { path: { id: "1" } } });
    expect(urls[0]).toMatch(/\/a\/1$/);
  });
});
