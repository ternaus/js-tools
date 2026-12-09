---
"@ternaus/openapi-typescript": patch
---

Drop an empty-properties `allOf` object member only when another member independently constrains the result to an object, and ignore annotations such as `description` on it. A lone `{type: object, properties: {}}` member keeps its previous output instead of becoming `unknown`, and a non-object sibling no longer makes the intersection accept primitives.
