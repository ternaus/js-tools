'use strict';

const { Linter, RuleTester } = require('eslint');
const assert = require('node:assert/strict');
const rule = require('../../../lib/rules/no-fetch-in-effect');
const typescriptParser = require('../../fixtures/ts-wrapper-parser');

const languageOptions = {
  ecmaVersion: 2024,
  sourceType: 'module',
  parserOptions: { ecmaFeatures: { jsx: true } },
};
const ruleTester = new RuleTester({ languageOptions });
const react = 'import { useCallback, useEffect, useLayoutEffect, useEffectEvent, startTransition } from "react";';
const effect = (body) => `${react} function App({ url, body }) { useEffect(() => { ${body} }, []); return null; }`;
const keepWrites = [{ allowFireAndForgetWrites: false }];

ruleTester.run('no-fetch-in-effect', rule, {
  valid: [
    'useEffect(() => { fetch("/a"); });',
    'import { useEffect } from "other"; useEffect(() => { fetch("/a"); });',
    'function useEffect(run) { run(); } useEffect(() => { fetch("/a"); });',
    `${react} fetch("/a"); function App() { fetch("/b"); useEffect(() => {}, []); return null; }`,
    `${react} import fetch from "./fetch"; useEffect(() => { fetch("/a"); });`,
    `${react} function App({ fetch }) { useEffect(() => { fetch("/a"); }, [fetch]); }`,
    effect('const fetch = stub; fetch(url);'),
    effect('const window = stub; window.fetch(url);'),
    effect('client.fetch(url); window[name](url); refetch();'),
    effect('function load() { fetch(url); } button.onclick = load;'),
    effect('const load = () => fetch(url); node.addEventListener("click", load);'),
    effect('node.addEventListener("click", async () => { await fetch(url); });'),
    effect('const observer = new IntersectionObserver(() => { fetch(url); }); observer.observe(node);'),
    effect('return () => { fetch(url); };'),
    effect('store.subscribe(() => fetch(url));'),
    effect('function load() { fetch(url); }'),
    effect('let load = () => fetch(url); load = noop; load();'),
    effect('load(); external.then(handle);'),
    effect('const load = () => { load(); other(); }; const other = () => load(); load();'),
    effect('[1].map((x) => x, () => fetch(url)); [1].reduce((sum) => sum, () => fetch(url));'),
    effect('setTimeout(noop, 10, () => fetch(url)); startTransition(noop, () => fetch(url));'),
    effect('class Loader { pending = fetch(url); } register(Loader);'),
    `${react} const load = useCallback(load, []); useEffect(load, []); useEffect(useCallback(load), []);`,
    effect('fetch(url, { method: "POST" }).then(null, report).then(undefined, report);'),
    effect('function ignore() {} fetch(url, { method: "POST" }).then(ignore);'),
    effect('fetch(url, { method: "POST" }).then(function () { done(); });'),
    effect('fetch(url, { ...defaults, method: "POST" });'),
    effect('ready ? fetch(url, { method: "POST" }) : fetch(other, { method: "PUT" });'),
    effect('const options = { method: "POST" }; fetch(url, options); fetch(other, options);'),
    effect('const a = b; const b = a; a(); const { c } = api; c(); const d = make(() => fetch(url)); d();'),
    `${react} function load() { return 1; } function App() { const onClick = () => fetch("/a"); useEffect(load, []); return <button onClick={onClick} />; }`,
    `${react} import load from "./load"; useEffect(load, []); useEffect(); useEffect(undefined);`,
    effect('fetch(url, { method: "POST", body });'),
    effect('void fetch(url, { method: "put" });'),
    effect('fetch(url, { method: "DELETE" }).catch(noop).finally(done);'),
    effect('fetch(url, { method: "PATCH" }).then(() => setSaved(true), noop);'),
    effect('const options = { method: "POST", keepalive: true }; body && fetch(url, options);'),
    effect('const send = async () => { await fetch(url, { method: `POST` }); }; send();'),
    effect('body ? window.fetch?.(url, { method: "POST" }) : undefined;'),
  ],
  invalid: [
    effect('fetch(url).then((response) => response.json());'),
    effect('window.fetch(url); '),
    effect('globalThis["fetch"](url);'),
    effect('self.fetch?.(url);'),
    effect('async function load() { await fetch(url); } load();'),
    effect('const load = async () => { const response = await fetch(url); }; void load();'),
    effect('(async () => { await fetch(url); })();'),
    effect('(function () { fetch(url); }());'),
    effect('outer(); function outer() { inner(); } function inner() { fetch(url); outer(); }'),
    effect('getToken().then((token) => fetch(url));'),
    effect('getToken().catch(() => { fetch(url); });'),
    effect('const load = (id) => fetch(id); ids.forEach(load);'),
    effect('Promise.all(ids.map((id) => fetch(id)));'),
    effect('new Promise((resolve) => resolve(fetch(url)));'),
    effect('setTimeout(() => fetch(url), 100);'),
    effect('const poll = () => fetch(url); window.setInterval(poll, 100);'),
    effect('startTransition(async () => { await fetch(url); });'),
    effect('fetch(url, { method: "GET" });'),
    effect('fetch(url, { method: "POST", ...overrides });'),
    effect('fetch(url, { method: "POST", [key]: "GET" });'),
    effect('const options = { method: "POST" }; options.method = "GET"; fetch(url, options);'),
    effect('const options = { method: "POST" }; adjust(options); fetch(url, options);'),
    effect('fetch(url, { method: "POST" }).then(function () { setData(arguments[0]); });'),
    effect('fetch(url, { method: "POST" }).then(function () { queue(() => arguments[0]); });'),
    effect('fetch(url, { method: "POST" }) ? done() : retry();'),
    effect('fetch(url, { method: "POST" }) || retry();'),
    effect('function load() { fetch(url); } load.call(null);'),
    effect('const load = () => fetch(url); load.apply(null, []);'),
    effect('window.fetch.call(window, url);'),
    effect('ids.sort(() => fetch(url)); ids.reduceRight(() => fetch(url));'),
    effect('job.then(noop, () => fetch(url));'),
    effect('class Loader { static pending = fetch(url); }'),
    effect('class Loader { [fetch(url)] = 1; }'),
    `${react} function App() { useEffect(useCallback(() => { fetch("/a"); }, []), []); }`,
    effect('fetch(url, { method: verb });'),
    effect('fetch(url, options);'),
    effect('fetch(url, { method: "POST" }).then((response) => response.json());'),
    effect('fetch(url, { method: "POST" }).then(handle);'),
    effect('const load = async () => { const response = await fetch(url, { method: "POST" }); }; load();'),
    effect('track(fetch(url, { method: "POST" }));'),
    effect('const send = () => fetch(url, { method: "POST" }); send();'),
    effect('fetch(url, { method: "POST" }).json();'),
    `${react} function load() { fetch("/a"); } function App() { useEffect(load, []); return null; }`,
    `${react} function App() { const load = useCallback(async () => { await fetch("/a"); }, []); useEffect(() => { load(); }, [load]); }`,
    `${react} function App() { const load = useEffectEvent(() => fetch("/a")); useEffect(() => load(), []); }`,
    'import React from "react"; React.useEffect(() => { fetch("/a"); }, []);',
    'import * as R from "react"; R.useEffect(() => { fetch("/a"); }, []);',
    'import { useEffect as useMount } from "react"; useMount(() => { fetch("/a"); });',
    'const { useEffect } = require("react"); useEffect(() => { fetch("/a"); });',
  ]
    .map((code) => ({ code, errors: [{ messageId: 'fetchInEffect' }] }))
    .concat(
      {
        code: `${react}\nuseLayoutEffect(() => {\n  fetch("/a");\n});`,
        errors: [{ messageId: 'fetchInEffect', data: { hook: 'useLayoutEffect', line: 3 }, line: 2 }],
      },
      {
        code: effect('fetch(url, { method: "POST" });'),
        options: keepWrites,
        errors: [{ messageId: 'fetchInEffect' }],
      },
    ),
});

new RuleTester({ languageOptions: { ...languageOptions, parser: typescriptParser } }).run(
  'no-fetch-in-effect TypeScript wrappers',
  rule,
  {
    valid: [effect('__nonNull(fetch(url, { method: __satisfies("POST") }));')],
    invalid: [
      {
        code: effect('const load = __satisfies(() => __nonNull(window.fetch)(url)); __nonNull(load)();'),
        errors: [{ messageId: 'fetchInEffect' }],
      },
    ],
  },
);

describe('no-fetch-in-effect on large modules', () => {
  const size = 4000;
  const lint = (code) =>
    new Linter().verify(code, [
      { languageOptions, plugins: { react: { rules: { rule } } }, rules: { 'react/rule': 'error' } },
    ]);
  const chain = Array.from({ length: size }, (_, index) => `function f${index}() { f${index + 1}(); f0(); }`).join(
    '\n',
  );
  const effects = 'useEffect(() => f0(), []);\n'.repeat(size);

  it('finishes on a long recursive call chain shared by many effects', function () {
    this.timeout(20_000);
    assert.deepEqual(lint(`${react}\n${chain}\nfunction f${size}() {}\n${effects}`), []);
    assert.equal(
      lint(`${react}\n${chain}\nfunction f${size}() { fetch('/a'); }\nuseEffect(() => f0(), []);`).length,
      1,
    );
  });
});
