'use strict';

const assert = require('node:assert/strict');
const { Linter, RuleTester } = require('eslint');
const rule = require('../../../lib/rules/jsx-no-constructed-context-values');

const tsWrappers = { parser: require('../../fixtures/ts-wrapper-parser') };

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2024,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run('jsx-no-constructed-context-values', rule, {
  valid: [
    {
      code: "import { createContext, createElement } from 'react'; const Context = createContext(null); function App() { document.createElement('div'); return document.createElement(x, <Context value={{}} />); }",
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { var a = b, b = a; return <Context value={a} />; }",
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { var a = a.b; return <Context value={a} />; }",
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { var a = a ? a : a; return <Context value={a} />; }",
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { const a0 = 1; const a1 = a0 || a0; const a2 = a1 || a1; const a3 = a2 || a2; const a4 = a3 || a3; const a5 = a4 || a4; const a6 = a5 || a5; const a7 = a6 || a6; const a8 = a7 || a7; const a9 = a8 || a8; const a10 = a9 || a9; const a11 = a10 || a10; const a12 = a11 || a11; const a13 = a12 || a12; const a14 = a13 || a13; const a15 = a14 || a14; const a16 = a15 || a15; const a17 = a16 || a16; const a18 = a17 || a17; const a19 = a18 || a18; const a20 = a19 || a19; const a21 = a20 || a20; const a22 = a21 || a21; const a23 = a22 || a22; const a24 = a23 || a23; const a25 = a24 || a24; const a26 = a25 || a25; const a27 = a26 || a26; const a28 = a27 || a27; const a29 = a28 || a28; const a30 = a29 || a29; const a31 = a30 || a30; const a32 = a31 || a31; const a33 = a32 || a32; const a34 = a33 || a33; const a35 = a34 || a34; const a36 = a35 || a35; const a37 = a36 || a36; const a38 = a37 || a37; const a39 = a38 || a38; const a40 = a39 || a39; return <Context value={a40} />; }",
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function render() { return <Context value={{ a: 1 }} />; } const App = other(() => <Context value={{ a: 1 }} />);",
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { return createElement(Context, { value: stable }); }",
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { return createElement(); }",
    },
    {
      code: "import { createContext, useMemo } from 'react'; const Context = createContext(null); function App() { const value = useMemo(() => ({ theme: 'dark' }), []); return <Context value={value} />; }",
    },
    {
      code: "const createContext = () => ({}); const Context = createContext(); function App() { return <Context value={{ theme: 'dark' }} />; }",
    },
    {
      code: "import { createContext } from 'react'; const Context = createContext(null); function renderValue() { return <Context value={{ theme: 'dark' }} />; }",
    },
    {
      code: 'import { createContext } from \'react\'; const Context = createContext(null); function App() { return <Context value="constant" />; }',
    },
  ],
  invalid: [
    {
      code: "import * as React from 'react'; import { createContext, createElement } from 'react'; const Context = createContext(null); function App() { return createElement(Context['Provider'], { value: {} }); }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import * as React from 'react'; import { createContext, createElement } from 'react'; const Context = createContext(null); function App() { return React['createElement'](Context, { value: {} }); }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import * as React from 'react'; const Context = React['createContext'](null); function App() { return <Context value={{}} />; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext, createElement } from 'react'; const Context = createContext(null); function App() { return createElement(Context, { value: { a: 1 } }); }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { var a = a || {}; return <Context value={a} />; }",
      errors: [{ messageId: 'withIdentifierMsg' }],
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { return <Context.Provider value={{ a: 1 }} />; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { return <div>{createElement(Context, { value: { a: 1 } })}</div>; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { return <div>{createElement(Context.Provider, { value: [] })}</div>; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { return <Context value={__satisfies({ a: 1 })} />; }",
      errors: [{ messageId: 'defaultMsg' }],
      languageOptions: tsWrappers,
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function App() { return <Context value={__nonNull({ a: 1 })} />; }",
      errors: [{ messageId: 'defaultMsg' }],
      languageOptions: tsWrappers,
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); const App = memo(() => <Context value={{ a: 1 }} />);",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); const App = memo(forwardRef((props, ref) => <Context value={{ a: 1 }} />));",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import * as React from 'react'; const Context = React.createContext(null); const App = React.forwardRef(function (props, ref) { return <Context value={{}} />; });",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext, createElement, forwardRef, memo } from 'react'; const Context = createContext(null); function _App() { return <Context value={{ a: 1 }} />; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext } from 'react'; const Context = createContext(null); function App() { return <Context value={{ theme: 'dark' }} />; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { Component, createContext } from 'react'; const Context = createContext(null); class App extends Component { render() { const value = [1, 2]; return <Context value={value} />; } }",
      errors: [{ messageId: 'withIdentifierMsg' }],
    },
    {
      code: "import { createContext } from 'react'; const Context = createContext(null); function App() { return <Context value={[/theme/]}/>; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext } from 'react'; const Context = createContext(null); function createValue() {} function App() { return <Context value={createValue} />; }",
      errors: [{ messageId: 'withIdentifierMsgFunc' }],
    },
    {
      code: "import { createContext } from 'react'; const Context = createContext(null); const Value = class {}; function App() { return <Context value={Value} />; }",
      errors: [{ messageId: 'withIdentifierMsg' }],
    },
    {
      code: "import { createContext } from 'react'; const Context = createContext(null); function App() { return <Context value={enabled && { theme: 'dark' }} />; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import * as React from 'react'; const Context = React.createContext(null); const App = () => <Context value={new Map()} />;",
      errors: [{ messageId: 'defaultMsg' }],
    },
    {
      code: "import { createContext } from 'react'; const Context = createContext(null); export default function () { return <Context value={{ theme: 'dark' }} />; }",
      errors: [{ messageId: 'defaultMsg' }],
    },
  ],
});

// A chain long enough to exhaust the call stack if each link were followed recursively. It runs
// through Linter, because RuleTester's AST cloning takes seconds on a file this long, and uses `var`,
// because the parser checks each `const` against every earlier one, which is quadratic. One chain
// mixes every kind of link: CI runs under coverage beside other packages, where one lint of this size
// takes seconds. The test guards against a stack overflow, not speed, so its timeout is wide.
describe('jsx-no-constructed-context-values on a long alias chain', () => {
  it('reports the object at the end of it', function () {
    this.timeout(30_000);
    const links = [
      (alias) => alias,
      (alias) => `${alias} || ${alias}`,
      (alias) => `flag ? ${alias} : other`,
      (alias) => `${alias}.child`,
    ];
    const chain = Array.from(
      { length: 10_000 },
      (_, index) => `var a${index + 1} = ${links[index % links.length](`a${index}`)};`,
    );
    const code = `import { createContext } from 'react'; const Context = createContext(null); var a0 = {}; ${chain.join(' ')} function App() { return <Context value={a10000} />; }`;

    const messages = new Linter().verify(code, {
      languageOptions: { sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
      plugins: { local: { rules: { rule } } },
      rules: { 'local/rule': 'error' },
    });

    assert.deepStrictEqual(
      messages.map((message) => message.messageId),
      ['withIdentifierMsg'],
    );
  });
});
