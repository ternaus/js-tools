---
"@ternaus/openapi-typescript": minor
"@ternaus/openapi-fetch": minor
---

Finish OpenAPI 3.2 support. openapi-typescript generates `parameters.querystring` for `in: querystring` parameters (the schema of `application/x-www-form-urlencoded` content, `string` for any other media type; before, the parameter was silently dropped), resolves `$ref` to `components.mediaTypes`, and types `style: cookie` like any other cookie parameter. openapi-fetch accepts `params.querystring`: a string is appended as the whole query string, an object is serialized as form-urlencoded with the default serializer. The other 3.2 fields (`$self`, tag `summary`/`parent`/`kind`, `dataValue`/`serializedValue`, `oauth2MetadataUrl`, device authorization, `defaultMapping`, XML `nodeType`) are accepted and do not change the generated types.
