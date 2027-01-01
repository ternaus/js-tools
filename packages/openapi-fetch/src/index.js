const PATH_PARAM_RE = /\{[^{}]+\}/g;

let lastID = 0;

/**
 * Returns a process-unique request ID. It avoids `Math.random()`, which Next.js
 * `cacheComponents` rejects during prerendering.
 */
export function randomID() {
  lastID += 1;
  return lastID.toString(36);
}

const METHODS = ["GET", "PUT", "POST", "DELETE", "OPTIONS", "HEAD", "PATCH", "TRACE", "QUERY"];
const URL_SCHEME = /^[a-z][a-z\d+.-]*:/i;
const RELATIVE_ORIGIN = "http://relative.invalid";
const DOT_SEGMENT_RE = /^(?:\.|%2e){1,2}$/i;

/** Binary and stream bodies that native fetch sends as they are. */
function isRawBody(body) {
  return (
    body instanceof Blob ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    typeof body?.getReader === "function"
  );
}

/**
 * The URL to give `relativeFetch`: the original relative string while the request still has the placeholder
 * URL, a root-relative URL if middleware rewrote it within the placeholder origin, otherwise undefined.
 */
function relativeURLOf(request, placeholderHref, relativeURL) {
  if (request.url === placeholderHref) {
    return relativeURL;
  }
  const url = new URL(request.url);
  return url.origin === RELATIVE_ORIGIN ? `${url.pathname}${url.search}${url.hash}` : undefined;
}

/**
 * Copy a Request into a RequestInit so its relative URL can be passed to fetch separately.
 * The body streams, except with `keepalive`, which native fetch only accepts for buffered bodies.
 */
async function requestToInit(request, requestInitExt) {
  const buffered = request.keepalive && request.body;
  return {
    ...requestInitExt,
    method: request.method,
    headers: request.headers,
    body: buffered ? await request.arrayBuffer() : (request.body ?? undefined),
    ...(request.body && !buffered ? { duplex: "half" } : {}),
    signal: request.signal,
    credentials: request.credentials,
    cache: request.cache,
    redirect: request.redirect,
    referrer: request.referrer,
    referrerPolicy: request.referrerPolicy,
    mode: request.mode,
    integrity: request.integrity,
    keepalive: request.keepalive,
  };
}

/**
 * Create an openapi-fetch client.
 * @type {import("./index.js").default}
 */
export default function createClient(clientOptions) {
  let {
    baseUrl = "",
    Request: CustomRequest = globalThis.Request,
    fetch: baseFetch = globalThis.fetch,
    relativeFetch: baseRelativeFetch,
    querySerializer: globalQuerySerializer,
    bodySerializer: globalBodySerializer,
    pathSerializer: globalPathSerializer,
    headers: baseHeaders,
    requestInitExt = undefined,
    ...baseOptions
  } = { ...clientOptions };
  requestInitExt = typeof process === "object" && process.versions?.undici ? requestInitExt : undefined;
  baseUrl = removeTrailingSlash(baseUrl);
  const globalMiddlewares = [];

  async function coreFetch(schemaPath, fetchOptions) {
    const {
      baseUrl: localBaseUrl,
      fetch = baseFetch,
      relativeFetch = baseRelativeFetch,
      Request = CustomRequest,
      headers,
      params = {},
      parseAs = "json",
      querySerializer: requestQuerySerializer,
      bodySerializer = globalBodySerializer ?? defaultBodySerializer,
      pathSerializer: requestPathSerializer,
      body,
      middleware: requestMiddlewares = [],
      ...init
    } = fetchOptions || {};
    let finalBaseUrl = baseUrl;
    if (localBaseUrl) {
      finalBaseUrl = removeTrailingSlash(localBaseUrl);
    }

    let querySerializer =
      typeof globalQuerySerializer === "function"
        ? globalQuerySerializer
        : createQuerySerializer(globalQuerySerializer);
    if (requestQuerySerializer) {
      querySerializer =
        typeof requestQuerySerializer === "function"
          ? requestQuerySerializer
          : createQuerySerializer({
              ...(typeof globalQuerySerializer === "object" ? globalQuerySerializer : {}),
              ...requestQuerySerializer,
            });
    }

    const pathSerializer = requestPathSerializer || globalPathSerializer || defaultPathSerializer;

    const serializedBody =
      body === undefined
        ? undefined
        : bodySerializer(
            body,
            // The serializer needs user headers; the later merge adds the default
            // Content-Type at lowest priority and preserves explicit null deletions.
            mergeHeaders(baseHeaders, headers, params.header),
          );
    // fetch derives the Content-Type of these from the body itself, or sends none
    const hasOwnContentType =
      serializedBody instanceof FormData ||
      serializedBody instanceof Blob ||
      serializedBody instanceof URLSearchParams ||
      (serializedBody === body && isRawBody(body));
    const finalHeaders = mergeHeaders(
      serializedBody === undefined || hasOwnContentType
        ? {}
        : {
            "Content-Type": "application/json",
          },
      baseHeaders,
      headers,
      params.header,
    );

    // Client level middleware take priority over request-level middleware
    const finalMiddlewares = [...globalMiddlewares, ...requestMiddlewares];

    const requestInit = {
      redirect: "follow",
      ...baseOptions,
      ...init,
      body: serializedBody,
      headers: finalHeaders,
    };

    let id;
    let options;
    const finalURL = createFinalURL(schemaPath, { baseUrl: finalBaseUrl, params, querySerializer, pathSerializer });
    // Request rejects relative URLs on runtimes without a document location. With `relativeFetch`,
    // middleware sees a Request on a placeholder origin and `relativeFetch` gets the relative URL.
    const useRelativeFetch = typeof relativeFetch === "function" && !URL_SCHEME.test(finalURL);
    let request = new Request(
      useRelativeFetch ? `${RELATIVE_ORIGIN}${finalURL.startsWith("/") ? "" : "/"}${finalURL}` : finalURL,
      requestInit,
    );
    const placeholderHref = useRelativeFetch ? request.url : undefined;
    let response;
    for (const key in init) {
      if (!(key in request)) {
        request[key] = init[key];
      }
    }

    if (finalMiddlewares.length) {
      id = randomID();

      options = Object.freeze({
        baseUrl: finalBaseUrl,
        fetch,
        parseAs,
        querySerializer,
        bodySerializer,
        pathSerializer,
      });
      for (const m of finalMiddlewares) {
        if (m && typeof m === "object" && typeof m.onRequest === "function") {
          const result = await m.onRequest({
            request,
            schemaPath,
            params,
            options,
            id,
          });
          if (result && result !== request) {
            if (result instanceof Request) {
              request = result;
            } else if (result instanceof Response) {
              response = result;
              break;
            } else {
              throw new Error("onRequest: must return new Request() or Response() when modifying the request");
            }
          }
        }
      }
    }

    if (!response) {
      try {
        const relativeURL = useRelativeFetch ? relativeURLOf(request, placeholderHref, finalURL) : undefined;
        response =
          relativeURL === undefined
            ? await fetch(request, requestInitExt)
            : await relativeFetch(relativeURL, await requestToInit(request, requestInitExt));
      } catch (error) {
        let errorAfterMiddleware = error;
        // execute in reverse-array order (first priority gets last transform)
        for (let i = finalMiddlewares.length - 1; i >= 0; i--) {
          const m = finalMiddlewares[i];
          if (m && typeof m === "object" && typeof m.onError === "function") {
            const result = await m.onError({
              request,
              error: errorAfterMiddleware,
              schemaPath,
              params,
              options,
              id,
            });
            if (result) {
              // if error is handled by returning a response, skip remaining middleware
              if (result instanceof Response) {
                errorAfterMiddleware = undefined;
                response = result;
                break;
              }

              if (result instanceof Error) {
                errorAfterMiddleware = result;
                continue;
              }

              throw new Error("onError: must return new Response() or instance of Error");
            }
          }
        }

        // rethrow error if not handled by middleware
        if (errorAfterMiddleware) {
          throw errorAfterMiddleware;
        }
      }

      // execute in reverse-array order (first priority gets last transform)
      if (finalMiddlewares.length) {
        for (let i = finalMiddlewares.length - 1; i >= 0; i--) {
          const m = finalMiddlewares[i];
          if (m && typeof m === "object" && typeof m.onResponse === "function") {
            const result = await m.onResponse({
              request,
              response,
              schemaPath,
              params,
              options,
              id,
            });
            if (result) {
              if (!(result instanceof Response)) {
                throw new Error("onResponse: must return new Response() when modifying the response");
              }
              response = result;
            }
          }
        }
      }
    }

    const contentLength = response.headers.get("Content-Length");
    if (
      response.status === 204 ||
      request.method === "HEAD" ||
      (contentLength === "0" && !response.headers.get("Transfer-Encoding")?.includes("chunked"))
    ) {
      return response.ok ? { data: undefined, response } : { error: undefined, response };
    }

    // parse response (falling back to .text() when necessary)
    if (response.ok) {
      if (parseAs === "stream") {
        return { data: response.body, response };
      }
      if (parseAs === "json" && !contentLength) {
        // Empty success bodies without Content-Length must not reach JSON.parse.
        const raw = await response.text();
        return { data: raw ? JSON.parse(raw) : undefined, response };
      }
      return { data: await response[parseAs](), response };
    }

    // handle errors (use text() when no content-length to safely handle empty bodies from proxies)
    const raw = await response.text();
    if (!raw) {
      // empty error body - return undefined to be consistent with status 204 handling
      return { error: undefined, response };
    }
    let error = raw;
    try {
      error = JSON.parse(raw);
    } catch {
      // noop - keep as raw text
    }
    return { error, response };
  }

  const client = {
    get baseUrl() {
      return baseUrl;
    },
    request(method, url, init) {
      return coreFetch(url, { ...init, method: method.toUpperCase() });
    },
    use(...middleware) {
      for (const m of middleware) {
        if (!m) {
          continue;
        }
        if (typeof m !== "object" || !("onRequest" in m || "onResponse" in m || "onError" in m)) {
          throw new Error("Middleware must be an object with one of `onRequest()`, `onResponse() or `onError()`");
        }
        globalMiddlewares.push(m);
      }
    },
    eject(...middleware) {
      for (const m of middleware) {
        const i = globalMiddlewares.indexOf(m);
        if (i !== -1) {
          globalMiddlewares.splice(i, 1);
        }
      }
    },
  };
  for (const method of METHODS) {
    client[method] = (url, init) => coreFetch(url, { ...init, method });
  }
  return client;
}

class PathCallForwarder {
  constructor(client, url) {
    for (const method of METHODS) {
      this[method] = (init) => client[method](url, init);
    }
  }
}

/**
 * Wrap openapi-fetch client to support a path based API.
 * @type {import("./index.js").wrapAsPathBasedClient}
 */
export function wrapAsPathBasedClient(coreClient) {
  // Cache endpoint forwarders on the client so repeated calls bypass the proxy.
  const client = Object.create(
    new Proxy(coreClient, {
      get(target, url) {
        const forwarder = new PathCallForwarder(target, url);
        client[url] = forwarder;
        return forwarder;
      },
    }),
  );

  return client;
}

/**
 * Convenience method to an openapi-fetch path based client.
 * Strictly equivalent to `wrapAsPathBasedClient(createClient(...))`.
 * @type {import("./index.js").createPathBasedClient}
 */
export function createPathBasedClient(clientOptions) {
  return wrapAsPathBasedClient(createClient(clientOptions));
}

/**
 * Serialize primitive param values
 * @type {import("./index.js").serializePrimitiveParam}
 */
/**
 * Query names are encoded so they cannot add fields to the query string; path names (matrix style) are left alone.
 * Brackets stay as they are: `deepObject` names (`filter[a]`) rely on them and they cannot split a field.
 * @param {string} name
 * @param {{ encodeNames?: boolean } | undefined} options
 */
function encodeParamName(name, options) {
  return options?.encodeNames ? encodeURIComponent(name).replace(/%5B/gi, "[").replace(/%5D/gi, "]") : name;
}

export function serializePrimitiveParam(name, value, options) {
  if (value === undefined || value === null) {
    return "";
  }
  if (typeof value === "object") {
    throw new Error(
      "Deeply-nested arrays/objects aren’t supported. Provide your own `querySerializer()` to handle these.",
    );
  }
  return `${encodeParamName(name, options)}=${options?.allowReserved === true ? value : encodeURIComponent(value)}`;
}

/**
 * Serialize object param (shallow only)
 * @type {import("./index.js").serializeObjectParam}
 */
export function serializeObjectParam(name, value, options) {
  if (!value || typeof value !== "object") {
    return "";
  }
  // RFC 6570: null and undefined members, and objects without other members, serialize to nothing
  const keys = Object.keys(value).filter((k) => value[k] != null);
  if (!keys.length) {
    return "";
  }
  const values = [];
  const joiner =
    {
      simple: ",",
      label: ".",
      matrix: ";",
    }[options.style] || "&";

  // explode: false
  if (options.style !== "deepObject" && options.explode === false) {
    for (const k of keys) {
      values.push(
        encodeParamName(k, options),
        options.allowReserved === true ? value[k] : encodeURIComponent(value[k]),
      );
    }
    const final = values.join(","); // note: values are always joined by comma in explode: false (but joiner can prefix)
    switch (options.style) {
      case "form": {
        return `${encodeParamName(name, options)}=${final}`;
      }
      case "label": {
        return `.${final}`;
      }
      case "matrix": {
        return `;${encodeParamName(name, options)}=${final}`;
      }
      default: {
        return final;
      }
    }
  }

  // explode: true
  for (const k of keys) {
    const finalName = options.style === "deepObject" ? `${name}[${k}]` : k;
    values.push(serializePrimitiveParam(finalName, value[k], options));
  }
  const final = values.join(joiner);
  return options.style === "label" || options.style === "matrix" ? `${joiner}${final}` : final;
}

/**
 * Serialize array param (shallow only)
 * @type {import("./index.js").serializeArrayParam}
 */
export function serializeArrayParam(name, value, options) {
  if (!Array.isArray(value)) {
    return "";
  }
  const items = value.filter((v) => v != null);
  if (!items.length) {
    return "";
  }

  // explode: false
  if (options.explode === false) {
    const joiner = { form: ",", spaceDelimited: "%20", pipeDelimited: "|" }[options.style] || ","; // note: for arrays, joiners vary wildly based on style + explode behavior
    const final = (options.allowReserved === true ? items : items.map((v) => encodeURIComponent(v))).join(joiner);
    switch (options.style) {
      case "simple": {
        return final;
      }
      case "label": {
        return `.${final}`;
      }
      case "matrix": {
        return `;${encodeParamName(name, options)}=${final}`;
      }
      default: {
        return `${encodeParamName(name, options)}=${final}`;
      }
    }
  }

  // explode: true
  const joiner = { simple: ",", label: ".", matrix: ";" }[options.style] || "&";
  const values = [];
  for (const v of items) {
    if (options.style === "simple" || options.style === "label") {
      values.push(options.allowReserved === true ? v : encodeURIComponent(v));
    } else {
      values.push(serializePrimitiveParam(name, v, options));
    }
  }
  return options.style === "label" || options.style === "matrix"
    ? `${joiner}${values.join(joiner)}`
    : values.join(joiner);
}

/**
 * Serialize query params to string
 * @type {import("./index.js").createQuerySerializer}
 */
export function createQuerySerializer(options) {
  return function querySerializer(queryParams) {
    const search = [];
    if (queryParams && typeof queryParams === "object") {
      for (const name in queryParams) {
        const value = queryParams[name];
        if (value === undefined || value === null) {
          continue;
        }
        if (Array.isArray(value)) {
          search.push(
            serializeArrayParam(name, value, {
              style: "form",
              explode: true,
              ...options?.array,
              allowReserved: options?.allowReserved || false,
              encodeNames: true,
            }),
          );
          continue;
        }
        if (typeof value === "object") {
          search.push(
            serializeObjectParam(name, value, {
              style: "deepObject",
              explode: true,
              ...options?.object,
              allowReserved: options?.allowReserved || false,
              encodeNames: true,
            }),
          );
          continue;
        }
        search.push(serializePrimitiveParam(name, value, { ...options, encodeNames: true }));
      }
    }
    return search.filter(Boolean).join("&");
  };
}

/**
 * Handle different OpenAPI 3.x serialization styles
 * @type {import("./index.js").defaultPathSerializer}
 * @see https://swagger.io/docs/specification/serialization/#path
 */
export function defaultPathSerializer(pathname, pathParams) {
  let nextURL = pathname;
  for (const match of pathname.match(PATH_PARAM_RE) ?? []) {
    let name = match.substring(1, match.length - 1);
    let explode = false;
    let style = "simple";
    if (name.endsWith("*")) {
      explode = true;
      name = name.substring(0, name.length - 1);
    }
    if (name.startsWith(".")) {
      style = "label";
      name = name.substring(1);
    } else if (name.startsWith(";")) {
      style = "matrix";
      name = name.substring(1);
    }
    if (!pathParams || pathParams[name] === undefined || pathParams[name] === null) {
      continue;
    }
    const value = pathParams[name];
    if (Array.isArray(value)) {
      nextURL = nextURL.replace(match, serializeArrayParam(name, value, { style, explode }));
      continue;
    }
    if (typeof value === "object") {
      nextURL = nextURL.replace(match, serializeObjectParam(name, value, { style, explode }));
      continue;
    }
    if (style === "matrix") {
      nextURL = nextURL.replace(match, `;${serializePrimitiveParam(name, value)}`);
      continue;
    }
    nextURL = nextURL.replace(match, style === "label" ? `.${encodeURIComponent(value)}` : encodeURIComponent(value));
  }
  // only segments that parameters filled in: `pathname` also carries the baseUrl, which may be `./api` or `../api`
  const template = pathname.split("/");
  if (nextURL.split("/").some((segment, i) => segment !== template[i] && DOT_SEGMENT_RE.test(segment))) {
    throw new Error("Invalid path dot segment.");
  }
  return nextURL;
}

/**
 * Serialize body object to string
 * @type {import("./index.js").defaultBodySerializer}
 */
export function defaultBodySerializer(body, headers) {
  if (body instanceof FormData || isRawBody(body)) {
    return body;
  }
  if (headers) {
    const contentType =
      typeof headers.get === "function"
        ? headers.get("Content-Type")
        : (headers["Content-Type"] ?? headers["content-type"]);
    const mediaType = contentType?.split(";")[0].trim().toLowerCase();
    if (mediaType === "application/x-www-form-urlencoded") {
      return serializeFormBody(body);
    }
    if (typeof body === "string" && mediaType?.startsWith("text/")) {
      return body;
    }
  }
  return body instanceof URLSearchParams ? body : JSON.stringify(body);
}

/**
 * OpenAPI form defaults: null and undefined fields are omitted, arrays repeat the field, objects are JSON.
 */
function serializeFormBody(body) {
  // a string is already a form; objects, URLSearchParams and `[name, value]` lists are fields
  const fields =
    typeof body !== "object"
      ? body
      : [...(body?.[Symbol.iterator] ? body : Object.entries(body ?? {}))].flatMap(([name, value]) =>
          [value]
            .flat()
            .filter((item) => item != null)
            .map((item) => {
              const json = typeof item.toJSON === "function" ? item.toJSON() : item;
              return [name, typeof json === "object" ? JSON.stringify(json) : json];
            }),
        );
  return String(new URLSearchParams(fields));
}

/**
 * Construct URL string from baseUrl and handle path and query params
 * @type {import("./index.js").createFinalURL}
 */
export function createFinalURL(pathname, options) {
  let finalURL = `${options.baseUrl}${pathname}`;
  if (options.params?.path) {
    // the serializer only sees the joined URL, so literal dot segments of the endpoint are rejected here
    if (options.pathSerializer === defaultPathSerializer && pathname.split("/").some((s) => DOT_SEGMENT_RE.test(s))) {
      throw new Error("Invalid path dot segment.");
    }
    finalURL = options.pathSerializer(finalURL, options.params.path);
  }
  // `in: querystring` excludes `in: query`: do not hand the custom serializer an empty object for it
  const onlyQuerystring = options.params.query === undefined && options.params.querystring !== undefined;
  let search = onlyQuerystring ? "" : options.querySerializer(options.params.query ?? {});
  if (search.startsWith("?")) {
    search = search.slice(1);
  }
  const querystring = options.params.querystring;
  if (querystring !== undefined) {
    // OpenAPI 3.2 `in: querystring`: a string is the serialized query string, an object is form-urlencoded with the default serializer (the custom querySerializer is typed for `query`)
    const whole = typeof querystring === "string" ? querystring : createQuerySerializer()(querystring);
    search = [search, whole.startsWith("?") ? whole.slice(1) : whole].filter(Boolean).join("&");
  }
  if (search) {
    finalURL += `?${search}`;
  }
  return finalURL;
}

/**
 * Merge headers a and b, with b taking priority
 * @type {import("./index.js").mergeHeaders}
 */
export function mergeHeaders(...allHeaders) {
  const finalHeaders = new Headers();
  for (const h of allHeaders) {
    if (!h || typeof h !== "object") {
      continue;
    }
    // a list may repeat a name: it replaces the earlier sources, then keeps every value
    const isList = h instanceof Headers || Array.isArray(h);
    const entries = isList ? [...new Headers(h)] : Object.entries(h);
    if (isList) {
      for (const [k] of entries) {
        finalHeaders.delete(k);
      }
    }
    for (const [k, v] of entries) {
      if (v === null) {
        finalHeaders.delete(k);
      } else if (Array.isArray(v)) {
        for (const v2 of v) {
          finalHeaders.append(k, v2);
        }
      } else if (v !== undefined) {
        finalHeaders[isList ? "append" : "set"](k, v);
      }
    }
  }
  return finalHeaders;
}

/**
 * Remove trailing slash from url
 * @type {import("./index.js").removeTrailingSlash}
 */
export function removeTrailingSlash(url) {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}
