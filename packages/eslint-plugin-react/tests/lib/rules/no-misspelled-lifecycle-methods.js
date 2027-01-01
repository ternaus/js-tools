'use strict';

const { RuleTester } = require('eslint');
const rule = require('../../../lib/rules/no-misspelled-lifecycle-methods');

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2024,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run('no-misspelled-lifecycle-methods', rule, {
  valid: [
    { code: "import { Component } from 'react'; class A extends Component { [componentDidMout]() {} }" },
    { code: "import { Component } from 'react'; class A extends Component { componentDidMount = () => {}; }" },
    { code: "import { Component } from 'react'; class A extends Component { title = 1; }" },
    { code: "import { Component } from 'react'; class A extends Component { Render = null; }" },
    { code: "import { Component } from 'react'; class A extends Component { 404() {} }" },
    "import React from 'react'; class Button extends React.Component { componentDidMount() {} }",
    "import { Component } from 'react'; class Button extends Component { static getDerivedStateFromProps() {} }",
    'class Button { componentDidMout() {} static componentDidMount() {} }',
    'const React = {}; class Button extends React.Component { componentDidMout() {} }',
  ],
  invalid: [
    {
      code: "import { Component } from 'react'; class A extends Component { ['componentDidMout']() {} }",
      errors: [{ messageId: 'misspelledMethod' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { [`componentDidMout`]() {} }",
      errors: [{ messageId: 'misspelledMethod' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { componentDidMout = () => {}; }",
      errors: [{ messageId: 'misspelledMethod' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { static componentDidMount = function () {}; }",
      errors: [{ messageId: 'instanceMethod' }],
    },
    {
      code: "import React from 'react'; class Button extends React.Component { componentDidMout() {} }",
      errors: [{ data: { actual: 'componentDidMout', expected: 'componentDidMount' }, messageId: 'misspelledMethod' }],
    },
    {
      code: "import { Component } from 'react'; class Button extends Component { static componentDidMount() {} }",
      errors: [{ data: { method: 'componentDidMount' }, messageId: 'instanceMethod' }],
    },
    {
      code: "import { PureComponent } from 'react'; class Button extends PureComponent { getDerivedStateFromProps() {} }",
      errors: [{ data: { method: 'getDerivedStateFromProps' }, messageId: 'staticMethod' }],
    },
    {
      code: "import React from 'react'; class Button extends React.Component { shouldComponentUpate() {} }",
      errors: [
        { data: { actual: 'shouldComponentUpate', expected: 'shouldComponentUpdate' }, messageId: 'misspelledMethod' },
      ],
    },
    {
      code: "import { Component } from 'react'; class Button extends Component { static 'componentDidMount'() {} }",
      errors: [{ data: { method: 'componentDidMount' }, messageId: 'instanceMethod' }],
    },
  ],
});
