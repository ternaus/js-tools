'use strict';

const { RuleTester } = require('eslint');
const rule = require('../../../lib/rules/prefer-use-state-lazy-initialization');

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2024,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run('prefer-use-state-lazy-initialization', rule, {
  valid: [
    {
      code: "import { useId as id, useState } from 'react'; import { useStore as store } from 'zustand'; const { useMemo: memoized } = require('react'); useState(id());",
    },
    {
      code: "import { useId as id, useState } from 'react'; import { useStore as store } from 'zustand'; const { useMemo: memoized } = require('react'); useState(format(id()));",
    },
    {
      code: "import { useId as id, useState } from 'react'; import { useStore as store } from 'zustand'; const { useMemo: memoized } = require('react'); useState(store());",
    },
    {
      code: "import { useId as id, useState } from 'react'; import { useStore as store } from 'zustand'; const { useMemo: memoized } = require('react'); useState(memoized(build, []));",
    },
    { code: "import { 'useStore' as store } from 'zustand'; import { useState } from 'react'; useState(store());" },
    { code: "import { use, useState } from 'react'; useState(useStore());" },
    { code: "import { use, useState } from 'react'; useState(store.useValue());" },
    { code: "import { use, useState } from 'react'; useState(store['useValue']());" },
    { code: "import { use, useState } from 'react'; useState(use(promise));" },
    { code: "import { use, useState } from 'react'; useState(format(useId()));" },
    { code: "import { use, useState } from 'react'; useState({ id: useId(), todos: createTodos() });" },
    { code: "import { use, useState } from 'react'; useState(<Row key={useId()} label={format()} />);" },
    { code: "import { use, useState } from 'react'; useState(Boolean(props.open));" },
    { code: "import { use, useState } from 'react'; useState(String(count));" },
    { code: "import { use, useState } from 'react'; useState(Number(input.value));" },
    { code: "import { use, useState } from 'react'; useState(class { total = sum() });" },
    "import { useState } from 'react'; useState = other; useState(buildValue());",
    {
      code: "import { useState } from 'react'; function App() { const [value] = useState(() => readInitialValue()); return value; }",
    },
    {
      code: 'function useState(value) { return [value]; } const [value] = useState(readInitialValue());',
    },
    {
      code: "import { useState } from 'react'; const [value] = useState({ formatter: () => createFormatter() });",
    },
  ],
  invalid: [
    {
      code: "import { useState } from 'react'; String = (value) => expensive(value); useState(String(raw));",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { build as make } from './build'; import { useState } from 'react'; useState(make());",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import * as React from 'react'; React['useState'](build());",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { use, useState } from 'react'; useState(Boolean(read()));",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { use, useState } from 'react'; useState(String(input.trim()));",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { use, useState } from 'react'; useState(user());",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { use, useState } from 'react'; useState(<Row label={format()} />);",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { use, useState } from 'react'; useState(class { static total = sum() });",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { use, useState } from 'react'; useState(class { [key()] = 1 });",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { use, useState } from 'react'; const String = (value) => parse(value); useState(String(raw));",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import { useState as state } from 'react'; const [value] = state(readInitialValue());",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "import * as React from 'react'; const [value] = React.useState(createInitialValue());",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
    {
      code: "const { useState } = require('react'); const [value] = useState({ todos: createTodos() });",
      errors: [{ messageId: 'useLazyInitialization' }],
    },
  ],
});
