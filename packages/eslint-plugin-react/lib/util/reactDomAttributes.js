// Props React documents for a host component that WHATWG does not list as content
// attributes of that element: controlled `value` on <select> and <textarea>, and
// the `href` React uses to de-duplicate inline <style> sheets.
// https://react.dev/reference/react-dom/components/select
// https://react.dev/reference/react-dom/components/style
// https://react.dev/reference/react-dom/components/textarea
const REACT_DOM_ATTRIBUTE_OVERRIDES = Object.freeze({
  select: Object.freeze({ value: null }),
  style: Object.freeze({ href: null }),
  textarea: Object.freeze({ value: null }),
});

export default REACT_DOM_ATTRIBUTE_OVERRIDES;
export { REACT_DOM_ATTRIBUTE_OVERRIDES as 'module.exports' };
