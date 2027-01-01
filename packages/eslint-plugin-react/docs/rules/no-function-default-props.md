# react/no-function-default-props

React 19 ignores `defaultProps` on function components and on components
created with `memo` or `forwardRef`. This rule reports an assignment only when
its target is statically proven to be a function component returning JSX or
React's `createElement`, or the result of React's `memo` or `forwardRef`. The legacy `createElement` still
fills `defaultProps` set on the outer object, but the automatic JSX runtime
does not.

```jsx
function Button({ size }) {
  return <button data-size={size} />;
}

Button.defaultProps = { size: 'medium' };
```

Use a JavaScript default parameter instead:

```jsx
function Button({ size = 'medium' }) {
  return <button data-size={size} />;
}
```

Class component `defaultProps` and unproven objects are not reported. No fix is
offered because safely rewriting destructuring, rest props, and public types
requires project-specific intent.
