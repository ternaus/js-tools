---
"@ternaus/openapi-fetch": patch
---

Harden `relativeFetch`: match the placeholder origin exactly, pass `api`, `./api` and `//host/path` base URLs through unchanged, forward the request body as a stream with `duplex: "half"`, and forward `keepalive`, `integrity` and `referrer`. Document the per-request option.
