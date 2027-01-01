---
"@ternaus/openapi-fetch": patch
---

Fix request serialization:

- Headers given as `[name, value]` pairs are sent under their names instead of `0`, `1`, ….
- Form-urlencoded bodies omit `null` and `undefined` fields, repeat array fields and send objects as JSON.
- `URLSearchParams`, `ArrayBuffer`, typed array and `ReadableStream` bodies are sent as they are, without a default JSON `Content-Type`.
- Query strings have no empty `&&` segments, and `null`, `undefined`, empty arrays and empty objects are omitted.
- A `./` or `../` in `baseUrl` is no longer rejected as a dot segment.
