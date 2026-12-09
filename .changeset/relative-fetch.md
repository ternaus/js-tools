---
"@ternaus/openapi-fetch": minor
"@ternaus/openapi-react-query": patch
---

Add a `relativeFetch` option for relative `baseUrl` values such as `/api`. When the final URL is relative, the client builds the `Request` for middleware on a placeholder origin and calls `relativeFetch(url, init)` with the unresolved URL and the request's method, headers and body. The existing `fetch` contract is unchanged, and clients without `relativeFetch` behave as before.
