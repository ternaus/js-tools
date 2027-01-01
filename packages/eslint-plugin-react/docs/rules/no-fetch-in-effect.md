# react/no-fetch-in-effect

Reports data loading with `fetch` inside `useEffect` or `useLayoutEffect`.
Enabled as an error in `all`; not part of `recommended`, because it is an
architecture choice rather than a React contract.

Loading in an effect starts after the first paint, runs again whenever the
effect does, and leaves caching, cancellation, and race handling to each
component. See [React's alternatives to fetching in
effects](https://react.dev/reference/react/useEffect#what-are-good-alternatives-to-data-fetching-in-effects).
Neither Biome 2.6 nor `eslint-plugin-react-hooks` 7 reports this.

## Incorrect

```jsx
import { useEffect, useState } from 'react';

function Albums() {
  const [albums, setAlbums] = useState([]);
  useEffect(() => {
    async function load() {
      const response = await fetch('/albums');
      setAlbums(await response.json());
    }
    load();
  }, []);
  return <AlbumList albums={albums} />;
}
```

## Correct

```jsx
import { useQuery } from '@tanstack/react-query';

function Albums() {
  const { data } = useQuery({
    queryKey: ['albums'],
    queryFn: () => fetch('/albums').then((response) => response.json()),
  });
  return <AlbumList albums={data} />;
}
```

A Server Component or a framework loader works too. Fetching from an event
handler is not reported.

## Options

```js
'react/no-fetch-in-effect': ['error', { allowFireAndForgetWrites: true }]
```

### `allowFireAndForgetWrites`

Default `true`. Skips a request that writes and does not read the answer, such
as an analytics beacon. Both conditions must hold:

- `method` is a literal `POST`, `PUT`, `PATCH`, or `DELETE` that nothing can
  override: no spread or unreadable computed key follows it, and an options
  object named by a `const` is used only as an argument of `fetch`;
- the result is discarded: a plain statement, `await` or `void` without an
  assignment, or a chain of `catch`, `finally`, and `then` whose success
  callback cannot see the response (no parameters and no use of `arguments`).

```js
useEffect(() => {
  fetch('/events', { method: 'POST', keepalive: true, body }).catch(() => {});
}, [body]);
```

A `POST` whose response is read, such as a GraphQL or search request, is still
reported. So is a write whose result is returned, including the concise arrow
`() => fetch(url, { method: 'POST' })`; use a block body. Set the option to
`false` to report writes too.

## Analysis boundary

The effect hook must be imported from `react`; aliases, namespace imports, and
`require` are recognized. `fetch`, `window.fetch`, `globalThis.fetch`, and
`self.fetch` count unless a local binding shadows them.

The rule follows functions that the effect runs:

- the callback itself, inline, named, or wrapped in `useCallback`;
- functions declared in the same file and called, including through other
  functions, immediately invoked functions, and functions wrapped in
  `useCallback` or `useEffectEvent`, also through `call` and `apply`;
- the callback argument of `then` (both), `catch`, `finally`, array methods such
  as `map`, `forEach`, and `sort`, `new Promise`, `startTransition`, timers, and
  `queueMicrotask`.

A function that is only defined or registered is not followed: event listeners,
observer and subscription callbacks, `on*` assignments, and the cleanup
function returned by the effect. Instance field initializers run on
construction and are not attributed to the effect. Imported functions, object and class methods,
reassigned bindings, and aliases of `fetch` or of a function are not followed
either. Array and promise methods are recognized by name, not by receiver type.

No automatic fix is offered, because choosing where the data is loaded changes
the application's design.
