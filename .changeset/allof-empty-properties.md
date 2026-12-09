---
"@ternaus/openapi-typescript": patch
---

Drop an `allOf` member declared as `{type: object, properties: {}}` like a bare `{type: object}`, so it no longer emits a `Record<string, never>` intersection that turns every property of the other members into `never`.
