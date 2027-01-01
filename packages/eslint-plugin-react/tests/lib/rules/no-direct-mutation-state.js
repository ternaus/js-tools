'use strict';

const { RuleTester } = require('eslint');
const rule = require('../../../lib/rules/no-direct-mutation-state');

const tsWrappers = { parser: require('../../fixtures/ts-wrapper-parser') };

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2024,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run('no-direct-mutation-state', rule, {
  valid: [
    { code: "import { Component } from 'react'; class A extends Component { f() { this[state].a = 1; } }" },
    { code: "import { Component } from 'react'; class A extends Component { f() { [local.a] = [this.state.a]; } }" },
    { code: "import { Component } from 'react'; class A extends Component { f() { delete local.a; } }" },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { for (const key in this.state) {} } }",
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { ({ a: local.a, ...local.rest } = this.state); } }",
    },
    {
      code: 'class NotAComponent { render() { this.state.count += 1; } }',
    },
    {
      code: "import * as React from 'react'; class App extends React.Component { increment() { this.setState(({ count }) => ({ count: count + 1 })); } render() { return null; } }",
    },
    {
      code: "import { Component } from 'react'; class App extends Component { constructor() { super(); this.state = { count: 0 }; } render() { return null; } }",
    },
    {
      code: "import { Component } from 'react'; class App extends Component { render() { function update() { this.state.count += 1; } return null; } }",
    },
  ],
  invalid: [
    {
      code: "import { Component } from 'react'; class A extends Component { f() { this['state'].a = 1; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { [this.state.a] = [1]; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { ({ a: this.state.a } = props); } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { ({ ...this.state.rest } = props); } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { [...this.state.list] = values; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { [this.state.a = 1] = values; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { delete this.state.a; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { delete this.state?.a; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { for (this.state.key in props) {} } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { for (this.state.item of items) {} } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class A extends Component { f() { __nonNull(this.state).a = 1; } }",
      errors: [{ messageId: 'noDirectMutation' }],
      languageOptions: tsWrappers,
    },
    {
      code: "import { Component } from 'react'; class App extends Component { increment() { this.state.count += 1; } render() { return null; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import * as React from 'react'; class App extends React.PureComponent { reset() { this.state.value = null; } render() { return null; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class App extends Component { increment() { this.state['count']++; } render() { return null; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
    {
      code: "import { Component } from 'react'; class App extends Component { constructor() { super(); setTimeout(() => { this.state.ready = true; }); } render() { return null; } }",
      errors: [{ messageId: 'noDirectMutation' }],
    },
  ],
});
