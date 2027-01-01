import ast from '../util/ast.js';
import docsUrl from '../util/docsUrl.js';
import lifecycleMethods from '../util/lifecycleMethods.js';
import reactComponents from '../util/reactComponents.js';

const INSTANCE_METHODS = new Set(lifecycleMethods.instance);
const STATIC_METHODS = new Set(lifecycleMethods.static);
const LIFECYCLE_METHODS = new Map(
  [...INSTANCE_METHODS, ...STATIC_METHODS].map((method) => [method.toLowerCase(), method]),
);
const COMMON_TYPOS = new Map([
  ['componentdidmout', 'componentDidMount'],
  ['componentdidupate', 'componentDidUpdate'],
  ['componentwillrecieveprops', 'componentWillReceiveProps'],
  ['componentwillunmout', 'componentWillUnmount'],
  ['getderivedstatefromprpos', 'getDerivedStateFromProps'],
  ['getsnapshotbeforeupate', 'getSnapshotBeforeUpdate'],
  ['shouldcomponentupate', 'shouldComponentUpdate'],
]);

/** @type {import('eslint').Rule.RuleModule} */
const exported = {
  meta: {
    docs: {
      category: 'Possible Errors',
      description: 'Disallow misspelled or incorrectly static React lifecycle methods',
      recommended: true,
      url: docsUrl('no-misspelled-lifecycle-methods'),
    },
    messages: {
      instanceMethod: '{{method}} is a React instance lifecycle method and cannot be static.',
      misspelledMethod: 'React lifecycle method {{actual}} is misspelled; use {{expected}}.',
      staticMethod: '{{method}} is a React static lifecycle method and must be static.',
    },
    schema: [],
  },

  create(context) {
    function check(node) {
      if (!reactComponents.isReactComponentClass(context, node.parent.parent)) {
        return;
      }

      const name = ast.getStaticName(node.key, node.computed);
      if (!name) {
        return;
      }

      const expected = LIFECYCLE_METHODS.get(name.toLowerCase()) ?? COMMON_TYPOS.get(name.toLowerCase());
      if (expected && expected !== name) {
        context.report({ data: { actual: name, expected }, messageId: 'misspelledMethod', node });
        return;
      }

      if (INSTANCE_METHODS.has(name) && node.static) {
        context.report({ data: { method: name }, messageId: 'instanceMethod', node });
      }
      if (STATIC_METHODS.has(name) && !node.static) {
        context.report({ data: { method: name }, messageId: 'staticMethod', node });
      }
    }

    return {
      MethodDefinition: check,
      PropertyDefinition(node) {
        if (ast.isFunction(node.value)) {
          check(node);
        }
      },
    };
  },
};

export default exported;
export { exported as 'module.exports' };
