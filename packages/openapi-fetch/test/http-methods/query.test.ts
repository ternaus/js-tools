import { describe, expect, test } from "vitest";
import createClient, { wrapAsPathBasedClient } from "../../src/index.js";
import { createObservedClient } from "../helpers.js";
import type { paths } from "./schemas/query.js";

describe("QUERY", () => {
  test("sends the QUERY method with a body", async () => {
    let seen: { method: string; body: string } | undefined;
    const client = createObservedClient<paths>({}, async (req) => {
      seen = { method: req.method, body: await req.text() };
      return Response.json([]);
    });
    await client.QUERY("/search", { body: { q: "cats" } });
    expect(seen).toEqual({ method: "QUERY", body: '{"q":"cats"}' });
  });

  test("requires the request body", async () => {
    const client = createObservedClient<paths>({});
    // @ts-expect-error the QUERY body is required
    await client.QUERY("/search", {});
  });

  test("does not offer QUERY on paths without it", async () => {
    const client = createObservedClient<paths>({});
    // @ts-expect-error only /search defines QUERY
    await client.QUERY("/cache/{key}", { params: { path: { key: "a" } } });
  });

  test("works through the path-based client", async () => {
    let method = "";
    const client = wrapAsPathBasedClient(
      createObservedClient<paths>({}, async (req) => {
        method = req.method;
        return Response.json([]);
      }),
    );
    await client["/search"].QUERY({ body: { q: "cats" } });
    expect(method).toBe("QUERY");
  });
});

describe("additionalOperations", () => {
  test("request() sends the method as written", async () => {
    let seen = "";
    const client = createClient<paths>({
      baseUrl: "https://fake-api.example",
      fetch: async (req) => {
        seen = `${req.method} ${new URL(req.url).pathname}`;
        return Response.json({ id: 1, name: "x" });
      },
    });
    const { data } = await client.request("PURGE", "/cache/{key}", { params: { path: { key: "abc" } } });
    expect(seen).toBe("PURGE /cache/abc");
    expect(data?.name).toBe("x");
  });

  test("request() rejects methods and paths that are not declared", async () => {
    const client = createObservedClient<paths>({});
    const anyMethod: string = "PURGE";
    // @ts-expect-error LINK is not an additional operation of this document
    await client.request("LINK", "/cache/{key}", { params: { path: { key: "abc" } } });
    // @ts-expect-error a method held in a plain string variable cannot be checked against the document
    await client.request(anyMethod, "/cache/{key}", { params: { path: { key: "abc" } } });
    // @ts-expect-error /search has no PURGE operation
    await client.request("PURGE", "/search", {});
  });
});

describe("path-based client", () => {
  test("does not expose additionalOperations as a method", () => {
    const client = wrapAsPathBasedClient(createObservedClient<paths>({}));
    // @ts-expect-error additionalOperations is path metadata, not a method
    client["/cache/{key}"].ADDITIONALOPERATIONS;
  });
});
