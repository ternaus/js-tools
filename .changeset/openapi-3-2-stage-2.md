---
"@ternaus/openapi-typescript": minor
---

Type the `itemSchema` of OpenAPI 3.2 sequential media types such as `text/event-stream` and `application/jsonl` as an array of items, in responses and request bodies. `schema`, when present, still describes the whole content and takes precedence. A 3.0 or 3.1 document that uses `itemSchema` is still rejected by lint.
