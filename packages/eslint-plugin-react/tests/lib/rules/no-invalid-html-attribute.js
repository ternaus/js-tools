'use strict';

const { RuleTester } = require('eslint');
const rule = require('../../../lib/rules/no-invalid-html-attribute');
const attributeIndex = require('../../fixtures/whatwg-attribute-index');

const JSX_SPELLINGS = { 'accept-charset': 'acceptCharset', 'http-equiv': 'httpEquiv', for: 'htmlFor' };
const attributeIndexCases = Object.entries(attributeIndex).flatMap(([attribute, elements]) =>
  elements.map((element) => `<${element} ${JSX_SPELLINGS[attribute] ?? attribute}={value} />`),
);

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2024,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run('no-invalid-html-attribute', rule, {
  valid: [
    ...attributeIndexCases,
    '<meta charSet="UTF-8" />',
    '<form method="POST" />',
    '<input type="Email" />',
    '<ol type="I" />',
    '<div contentEditable="plaintext-only" />',
    '<div contentEditable="" spellCheck="" />',
    '<link rel="preconnect" href="https://cdn.test" crossOrigin="" />',
    '<video preload="" />',
    '<link blocking="render" />',
    '<script blocking="" />',
    '<style blocking=" render " />',
    '<style href="theme" precedence="medium">{css}</style>',
    "import { createElement } from 'react'; createElement('style', { href: 'theme', precedence: 'medium' });",
    "import React from 'react'; React.createElement('div', { [href]: '/docs' });",
    "import React from 'react'; React.createElement('a', { ['href']: '/docs' });",
    "import { createElement } from 'react'; createElement = other; createElement('div', { rel: 'alternate' });",
    '<button type="submit" className="primary" data-variant="compact" aria-label="Save" />',
    '<button type="submit" name="operation">Save</button>',
    '<input type="email" defaultValue="address@example.com" />',
    '<input value={name} onChange={setName} />',
    '<img alt="Profile photo" src="/profile.webp" />',
    '<input accept="image/*" name="avatar" />',
    '<input autoComplete="email" maxLength={254} />',
    '<img loading="lazy" />',
    '<iframe loading="lazy" />',
    '<script type="application/ld+json">{"{}"}</script>',
    '<select name="usageStatus" />',
    '<select value={status} onChange={handleChange}><option value="queued">Queued</option></select>',
    '<textarea name="message" maxLength={4000} />',
    '<textarea value={message} onChange={handleChange} />',
    '<video src="/video.mp4"><track src="/captions.vtt" /></video>',
    '<optgroup label="Cars" />',
    '<option label="Car" />',
    '<option value="queued" />',
    '<button form="checkout" popoverTarget="menu" popoverTargetAction="show" />',
    '<fieldset form="checkout" />',
    '<object form="checkout" />',
    '<output form="checkout" />',
    '<progress max={total} value={done} />',
    '<meter min={0} max={1} low={0.25} high={0.75} optimum={0.5} value={0.4} />',
    '<data value="8">Eight</data>',
    '<form target="popupwindow" />',
    '<button formTarget="popupwindow" />',
    '<a href="/docs" target="_BLANK" />',
    '<a href="/docs" target="with space" />',
    '<a href="/docs" target="<" />',
    '<a href="/docs" target={dynamicTarget} />',
    '<button formTarget={someVar} />',
    '<div align="center" />',
    '<a rel="custom-token" href="/docs" />',
    '<Button href="/docs" type="not-an-html-button-type" />',
    '<View href="/docs" />',
    '<button type={buttonType} />',
    '<div {...props} href="/docs" />',
    "React.createElement('button', { type: 'not-an-html-button-type' });",
    "const React = { createElement() {} }; React.createElement('button', { type: 'not-an-html-button-type' });",
    "import React from 'react'; React.createElement('button', { type: 'submit' });",
    "import { createElement } from 'react'; createElement('button', { type: 'submit', name: 'operation' });",
    "import { createElement } from 'react'; createElement('input', { type: 'email' });",
    "import React from 'react'; React.createElement('select', { value: status, onChange: handleChange });",
    "import { createElement } from 'react'; createElement('textarea', { value: message, onChange: handleChange });",
  ],
  invalid: [
    {
      code: '<link blocking="RENDER" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'blocking', element: 'link', value: 'RENDER' } }],
    },
    {
      code: '<script blocking="render later" />',
      errors: [
        { messageId: 'invalidValue', data: { attribute: 'blocking', element: 'script', value: 'render later' } },
      ],
    },
    {
      code: '<input type="wee\u212A" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'type', element: 'input', value: 'wee\u212A' } }],
    },
    {
      code: '<ul value={3} />',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'value', element: 'ul' } }],
    },
    {
      code: '<div sizes="100vw" />',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'sizes', element: 'div' } }],
    },
    {
      code: '<title href="/docs" />',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'href', element: 'title' } }],
    },
    {
      code: '<div contentEditable="always" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'contenteditable', element: 'div', value: 'always' } }],
    },
    {
      code: '<img crossOrigin="include" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'crossorigin', element: 'img', value: 'include' } }],
    },
    {
      code: "import React from 'react'; React.createElement('div', { ['href']: '/docs' });",
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'href', element: 'div' } }],
    },
    {
      code: '<div name="operation" />',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'name', element: 'div' } }],
    },
    {
      code: '<div href="/docs" />',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'href', element: 'div' } }],
    },
    {
      code: '<div value="queued" />',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'value', element: 'div' } }],
    },
    {
      code: '<progress min={0} max={10} />',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'min', element: 'progress' } }],
    },
    {
      code: '<meter step={1} value={0.4} />',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'step', element: 'meter' } }],
    },
    {
      code: '<data max="8">Eight</data>',
      errors: [{ messageId: 'invalidAttribute', data: { attribute: 'max', element: 'data' } }],
    },
    {
      code: '<button type="link" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'type', element: 'button', value: 'link' } }],
    },
    {
      code: '<input type="telephone" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'type', element: 'input', value: 'telephone' } }],
    },
    {
      code: '<meta charSet="latin-1" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'charset', element: 'meta', value: 'latin-1' } }],
    },
    {
      code: "import React from 'react'; React.createElement('form', { method: 'put' });",
      errors: [{ messageId: 'invalidValue', data: { attribute: 'method', element: 'form', value: 'put' } }],
    },
    {
      code: '<form target="_popupwindow" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'target', element: 'form', value: '_popupwindow' } }],
    },
    {
      code: String.raw`<a target={"\t<"} />`,
      errors: [{ messageId: 'invalidValue', data: { attribute: 'target', element: 'a', value: '\t<' } }],
    },
    {
      code: String.raw`<button formTarget={"\n<"} />`,
      errors: [{ messageId: 'invalidValue', data: { attribute: 'formtarget', element: 'button', value: '\n<' } }],
    },
    {
      code: '<form target="" />',
      errors: [{ messageId: 'invalidValue', data: { attribute: 'target', element: 'form', value: '' } }],
    },
  ],
});
