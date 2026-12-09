---
"@ternaus/openapi-typescript": minor
"@ternaus/openapi-typescript-helpers": minor
"@ternaus/openapi-fetch": minor
---

Accept `openapi: 3.2.x` documents and add the first OpenAPI 3.2 constructs. The generator emits a path item's `query` operation and its `additionalOperations` (keyed by the method as written) in `paths`; both are checked for path parameters and omitted from 3.0 and 3.1 output. `HttpMethod` gains `"query"`, and the helpers export `AdditionalMethod` and `PathsWithAdditionalMethod`. `openapi-fetch` adds `client.QUERY()` and types `client.request()` for additional operations. Streaming `itemSchema`, `in: querystring` and the remaining 3.2 additions follow in later releases (issue #34).
