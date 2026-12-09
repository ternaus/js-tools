---
"@ternaus/openapi-fetch": patch
---

Encode query parameter names in the default serializers. A name such as `a&admin=true` (an open `additionalProperties` object forwarded from untrusted input) added a field to the query string and a space was sent raw. Names are now percent-encoded; `[` and `]` stay literal so `deepObject` names like `filter[a]` are unchanged.
