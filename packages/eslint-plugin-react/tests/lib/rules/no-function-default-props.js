'use strict';

const { RuleTester } = require('eslint');
const rule = require('../../../lib/rules/no-function-default-props');

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2024,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run('no-function-default-props', rule, {
  valid: [
    { code: 'const A = other(() => <div />); A.defaultProps = {};' },
    {
      code: "import * as React from 'react'; import { forwardRef, memo } from 'react'; const A = memo(() => <div />); A[defaultProps] = {};",
    },
    'function Button({ size = "medium" }) { return <button data-size={size} />; }',
    'const config = {}; config.defaultProps = { size: "medium" };',
    `
      import React from 'react';
      class Button extends React.Component {
        static defaultProps = { size: 'medium' };
      }
    `,
  ],
  invalid: [
    {
      code: "import * as React from 'react'; import { forwardRef, memo } from 'react'; const A = memo(() => <div />); A.defaultProps = {};",
      errors: [{ messageId: 'defaultProps' }],
    },
    {
      code: "import * as React from 'react'; import { forwardRef, memo } from 'react'; const A = React.memo(Imported); A.defaultProps = {};",
      errors: [{ messageId: 'defaultProps' }],
    },
    {
      code: "import * as React from 'react'; import { forwardRef, memo } from 'react'; const A = forwardRef((props, ref) => <div />); A.defaultProps = {};",
      errors: [{ messageId: 'defaultProps' }],
    },
    { code: 'const _A = () => <div />; _A.defaultProps = {};', errors: [{ messageId: 'defaultProps' }] },
    { code: "const A = () => <div />; A['defaultProps'] = {};", errors: [{ messageId: 'defaultProps' }] },
    { code: 'const A = () => <div />; A[`defaultProps`] = {};', errors: [{ messageId: 'defaultProps' }] },
    {
      code: 'function Button({ size }) { return <button data-size={size} />; } Button.defaultProps = { size: "medium" };',
      errors: [{ messageId: 'defaultProps' }],
    },
    {
      code: 'const Button = ({ size }) => <button data-size={size} />; Button.defaultProps = { size: "medium" };',
      errors: [{ messageId: 'defaultProps' }],
    },
  ],
});
