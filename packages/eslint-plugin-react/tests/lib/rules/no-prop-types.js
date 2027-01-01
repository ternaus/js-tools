'use strict';

const { RuleTester } = require('eslint');
const rule = require('../../../lib/rules/no-prop-types');

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2024,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run('no-prop-types', rule, {
  valid: [
    { code: "import * as React from 'react'; const A = () => React[createElement]('div'); A.propTypes = {};" },
    "const A = () => document.createElement('div'); A.propTypes = {};",
    "import { createElement } from './dom'; const A = () => createElement('div'); A.propTypes = {};",
    "const createElement = (tag) => tag; const A = () => createElement('div'); A.propTypes = {};",
    "const A = () => React.createElement('div'); A.propTypes = {};",
    { code: 'const A = other(() => <div />); A.propTypes = {};' },
    {
      code: "import * as React from 'react'; import { forwardRef, memo } from 'react'; const A = memo(() => <div />); A[propTypes] = {};",
    },
    'const schema = { string: true }; schema.propTypes = { label: schema.string };',
    'function NotAComponent() { return null; } NotAComponent.propTypes = {};',
    `
      import React from 'react';
      class NotAComponent {
        static propTypes = {};
      }
    `,
  ],
  invalid: [
    {
      code: "import * as React from 'react'; const A = () => React['createElement']('div'); A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: "import * as React from 'react'; const A = React[`memo`](Imported); A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: "import * as React from 'react'; import { createElement, memo } from 'react'; const A = () => createElement('div'); A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: "import * as React from 'react'; import { createElement, memo } from 'react'; function A() { return React.createElement('div'); } A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: "import * as React from 'react'; import { createElement, memo } from 'react'; const A = ({ on }) => on && createElement('div'); A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: "const { createElement } = require('react'); const A = () => { return createElement('div'); }; A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: "import * as React from 'react'; import { forwardRef, memo } from 'react'; const A = memo(() => <div />); A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: "import * as React from 'react'; import { forwardRef, memo } from 'react'; const A = React.memo(Imported); A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: "import * as React from 'react'; import { forwardRef, memo } from 'react'; const A = forwardRef((props, ref) => <div />); A.propTypes = {};",
      errors: [{ messageId: 'propTypes' }],
    },
    { code: 'const _A = () => <div />; _A.propTypes = {};', errors: [{ messageId: 'propTypes' }] },
    { code: "const A = () => <div />; A['propTypes'] = {};", errors: [{ messageId: 'propTypes' }] },
    { code: 'const A = () => <div />; A[`propTypes`] = {};', errors: [{ messageId: 'propTypes' }] },
    {
      code: "import React from 'react'; class A extends React.Component { static ['propTypes'] = {}; }",
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: 'function Button() { return <button />; } Button.propTypes = { label: PropTypes.string };',
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: 'const Button = () => <button />; Button.propTypes = { label: PropTypes.string };',
      errors: [{ messageId: 'propTypes' }],
    },
    {
      code: `
        import React from 'react';
        class Button extends React.Component {
          static propTypes = { label: PropTypes.string };
        }
      `,
      errors: [{ messageId: 'propTypes' }],
    },
  ],
});
