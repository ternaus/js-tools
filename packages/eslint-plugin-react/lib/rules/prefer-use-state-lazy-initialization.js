import ast from '../util/ast.js';
import docsUrl from '../util/docsUrl.js';
import reactImports from '../util/reactImports.js';

const messages = {
  useLazyInitialization: 'Pass a lazy initializer to useState to avoid recomputing the initial value on every render.',
};

const HOOK_NAME = /^use(?:$|[A-Z0-9])/u;
const COERCIONS = new Set(['Boolean', 'Number', 'String']);

function isHookCall(context, node) {
  if (node.type !== 'CallExpression') {
    return false;
  }
  const { callee } = node;
  if (callee.type === 'MemberExpression') {
    return HOOK_NAME.test(ast.getStaticName(callee.property, callee.computed) ?? '');
  }
  if (callee.type !== 'Identifier') {
    return false;
  }
  // An alias such as `import { useId as id }` is a hook under its imported name.
  return HOOK_NAME.test(callee.name) || HOOK_NAME.test(reactImports.getImportBinding(context, callee)?.imported ?? '');
}

// A built-in coercion costs nothing by itself; calls in its arguments are found on their own.
function isCostlyCall(context, node) {
  if (node.type !== 'CallExpression') {
    return false;
  }
  const { callee } = node;
  if (callee.type !== 'Identifier' || !COERCIONS.has(callee.name)) {
    return true;
  }
  const variable = reactImports.getVariable(context, callee);
  return Boolean(variable?.defs?.length) || reactImports.isReassigned(variable);
}

/** @type {import('eslint').Rule.RuleModule} */
const exported = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Prefer lazy initialization for React useState values that call a function',
      category: 'performance',
      recommended: true,
      url: docsUrl('prefer-use-state-lazy-initialization'),
    },
    messages,
    schema: [],
  },

  create(context) {
    return {
      CallExpression(node) {
        const initializer = node.arguments[0];
        if (
          !initializer ||
          !reactImports.isReactCall(context, node, 'useState') ||
          // A hook has to run on every render, so it cannot move into an initializer function.
          ast.someEvaluatedNode(initializer, (current) => isHookCall(context, current)) ||
          !ast.someEvaluatedNode(initializer, (current) => isCostlyCall(context, current))
        ) {
          return;
        }
        context.report({ messageId: 'useLazyInitialization', node: initializer });
      },
    };
  },
};

export default exported;
export { exported as 'module.exports' };
