import { describe, expect, test } from "vitest";
import createClient, { type FetchOptions, type HeadersOptions } from "../../src/index.js";
import { createObservedClient } from "../helpers.js";
import type { paths } from "./schemas/common.js";

describe("createClient options", () => {
  test("baseUrl", async () => {
    let actualURL = new URL("https://fakeurl.example");
    const client = createObservedClient<paths>({ baseUrl: "https://api.foo.bar/v2" }, async (req) => {
      actualURL = new URL(req.url);
      return Response.json([]);
    });
    await client.GET("/resources");
    expect(actualURL.href).toBe("https://api.foo.bar/v2/resources");
  });

  test("relativeFetch receives a relative baseUrl unresolved", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createClient<paths>({
      baseUrl: "/api",
      relativeFetch: async (url, init) => {
        calls.push({ url, init });
        return Response.json({});
      },
    });
    await client.GET("/query-params", { params: { query: { number: 2 } } });
    expect(calls[0]?.url).toBe("/api/query-params?number=2");
    expect(calls[0]?.init.method).toBe("GET");
  });

  test("relativeFetch receives the serialized request body and headers", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createClient<any>({
      baseUrl: "/api",
      relativeFetch: async (url, init) => {
        calls.push({ url, init });
        return Response.json({});
      },
    });
    await client.POST("/resources", { body: { name: "x" } });
    expect(calls[0]?.url).toBe("/api/resources");
    expect(calls[0]?.init.method).toBe("POST");
    expect(new Headers(calls[0]?.init.headers).get("content-type")).toBe("application/json");
    expect(calls[0]?.init.body).toBeInstanceOf(ReadableStream);
    expect(await new Response(calls[0]?.init.body as ReadableStream).text()).toBe('{"name":"x"}');
    expect(calls[0]?.init).toMatchObject({ duplex: "half" });
  });

  test.each([
    ["api", "api/resources"],
    ["./api", "./api/resources"],
    ["//api.example.com/v1", "//api.example.com/v1/resources"],
  ])("relativeFetch keeps the relative form of baseUrl %s", async (baseUrl, expected) => {
    const urls: string[] = [];
    const client = createClient<paths>({
      baseUrl,
      relativeFetch: async (url) => {
        urls.push(url);
        return Response.json([]);
      },
    });
    await client.GET("/resources");
    expect(urls).toEqual([expected]);
  });

  test("relativeFetch is skipped when middleware moves the request to another origin", async () => {
    const seen: string[] = [];
    const client = createClient<paths>({
      baseUrl: "/api",
      fetch: async (req) => {
        seen.push(req.url);
        return Response.json([]);
      },
      relativeFetch: async () => {
        throw new Error("unexpected");
      },
    });
    for (const target of ["http://relative.invalid:8080/x", "http://relative.invalid.example/x"]) {
      await client.GET("/resources", { middleware: [{ onRequest: () => new Request(target) }] });
    }
    expect(seen).toEqual(["http://relative.invalid:8080/x", "http://relative.invalid.example/x"]);
  });

  test("relativeFetch forwards keepalive, integrity and referrer", async () => {
    let init: RequestInit | undefined;
    const client = createClient<paths>({
      baseUrl: "/api",
      keepalive: true,
      integrity: "sha256-abc",
      relativeFetch: async (_url, i) => {
        init = i;
        return Response.json([]);
      },
    });
    await client.GET("/resources");
    expect(init?.keepalive).toBe(true);
    expect(init?.integrity).toBe("sha256-abc");
    expect(init?.referrer).toBe("about:client");
  });

  test("relativeFetch gets a buffered body with keepalive, which a native Request accepts", async () => {
    let request: Request | undefined;
    const client = createClient<any>({
      baseUrl: "/api",
      keepalive: true,
      relativeFetch: async (url, init) => {
        request = new Request(`http://localhost${url}`, init);
        return Response.json({});
      },
    });
    await client.POST("/resources", { body: { name: "x" } });
    expect(await request?.text()).toBe('{"name":"x"}');
  });

  test("relativeFetch is not used for an absolute baseUrl", async () => {
    const urls: string[] = [];
    const client = createClient<paths>({
      baseUrl: "https://api.foo.bar",
      fetch: async (req) => {
        urls.push(req.url);
        return Response.json([]);
      },
      relativeFetch: async () => {
        throw new Error("unexpected");
      },
    });
    await client.GET("/resources");
    expect(urls).toEqual(["https://api.foo.bar/resources"]);
  });

  test("middleware sees a Request for a relative URL and may replace it", async () => {
    const seen: string[] = [];
    const client = createClient<paths>({
      baseUrl: "/api",
      relativeFetch: async (url) => {
        seen.push(url);
        return Response.json([]);
      },
    });
    client.use({
      onRequest({ request }) {
        return new Request(request.url.replace("/api", "/v2"), request);
      },
    });
    await client.GET("/resources");
    expect(seen).toEqual(["/v2/resources"]);
  });

  test("baseUrl removes trailing slash", async () => {
    let actualURL = new URL("https://fakeurl.example");
    const client = createObservedClient<paths>({ baseUrl: "https://api.foo.bar/v3/" }, async (req) => {
      actualURL = new URL(req.url);
      return Response.json([]);
    });
    await client.GET("/resources");
    expect(actualURL.href).toBe("https://api.foo.bar/v3/resources");
  });

  test("baseUrl per request", async () => {
    let actualURL = new URL("https://fakeurl.example");
    const client = createObservedClient<paths>({ baseUrl: "https://fakeurl.example" }, async (req) => {
      actualURL = new URL(req.url);
      return Response.json([]);
    });

    const localBaseUrl = "https://api.foo.bar/v3";
    await client.GET("/resources", { baseUrl: localBaseUrl });

    expect(actualURL.href).toBe("https://api.foo.bar/v3/resources");
  });

  test("baseUrl per request causes no override on default baseUrl", async () => {
    let actualURL = new URL("https://fakeurl.example");
    const client = createObservedClient<paths>({ baseUrl: "https://api.foo.bar/v2/" }, async (req) => {
      actualURL = new URL(req.url);
      return Response.json([]);
    });

    const localBaseUrl = "https://api.foo.bar/v3";
    await client.GET("/resources", { baseUrl: localBaseUrl });

    expect(actualURL.href).toBe("https://api.foo.bar/v3/resources");

    await client.GET("/resources");

    expect(actualURL.href).toBe("https://api.foo.bar/v2/resources");
  });

  describe("content-type", () => {
    const BODY_ACCEPTING_METHODS = [["PUT"], ["POST"], ["DELETE"], ["OPTIONS"], ["PATCH"]] as const;
    const ALL_METHODS = [...BODY_ACCEPTING_METHODS, ["GET"], ["HEAD"]] as const;

    async function fireRequestAndGetContentType(options: {
      defaultHeaders?: HeadersOptions;
      method: (typeof ALL_METHODS)[number][number];
      fetchOptions: FetchOptions<any>;
    }) {
      let headers = new Headers();
      const client = createObservedClient<any>({ headers: options.defaultHeaders }, async (req) => {
        headers = req.headers;
        return Response.json([]);
      });
      await client[options.method]("/resources", options.fetchOptions as any);
      return headers.get("content-type");
    }

    test.each(ALL_METHODS)("no content-type for body-less requests - %s", async (method) => {
      const contentType = await fireRequestAndGetContentType({
        method,
        fetchOptions: {},
      });

      expect(contentType).toBe(null);
    });

    test.each(ALL_METHODS)("no content-type for `undefined` body requests - %s", async (method) => {
      const contentType = await fireRequestAndGetContentType({
        method,
        fetchOptions: { body: undefined },
      });

      expect(contentType).toBe(null);
    });

    const BODIES = [{ prop: "a" }, {}, "", "str", null, false, 0, 1, new Date("2024-08-07T09:52:00.836Z")] as const;
    const METHOD_BODY_COMBINATIONS = BODY_ACCEPTING_METHODS.flatMap(([method]) =>
      BODIES.map((body) => [method, body] as const),
    );

    test.each(METHOD_BODY_COMBINATIONS)(
      "implicit default content-type for body-full requests - %s, %j",
      async (method, body) => {
        const contentType = await fireRequestAndGetContentType({
          method,
          fetchOptions: { body },
        });

        expect(contentType).toBe("application/json");
      },
    );

    test.each(METHOD_BODY_COMBINATIONS)(
      "provided default content-type for body-full requests - %s, %j",
      async (method, body) => {
        const contentType = await fireRequestAndGetContentType({
          defaultHeaders: { "content-type": "application/my-json" },
          method,
          fetchOptions: { body },
        });

        expect(contentType).toBe("application/my-json");
      },
    );

    test.each(METHOD_BODY_COMBINATIONS)(
      "native-fetch default content-type for body-full requests, when default is suppressed - %s, %j",
      async (method, body) => {
        const contentType = await fireRequestAndGetContentType({
          defaultHeaders: { "content-type": null },
          method,
          fetchOptions: { body },
        });
        // the fetch implementation won't allow sending a body without content-type,
        // and it defaults to `text/plain;charset=UTF-8`, however the actual default value
        // is irrelevant and might be flaky across different fetch implementations
        // for us, it's important that it's not `application/json`
        expect(contentType).not.toBe("application/json");
      },
    );

    test.each(METHOD_BODY_COMBINATIONS)(
      "specified content-type for body-full requests - %s, %j",
      async (method, body) => {
        const contentType = await fireRequestAndGetContentType({
          method,
          fetchOptions: {
            body,
            headers: { "content-type": "application/my-json" },
          },
        });

        expect(contentType).toBe("application/my-json");
      },
    );

    test.each(METHOD_BODY_COMBINATIONS)(
      "specified content-type for body-full requests, even when default is suppressed - %s, %j",
      async (method, body) => {
        const contentType = await fireRequestAndGetContentType({
          method,
          fetchOptions: {
            body,
            headers: { "content-type": "application/my-json" },
          },
        });

        expect(contentType).toBe("application/my-json");
      },
    );
  });
});
