import ast from '../util/ast.js';
import docsUrl from '../util/docsUrl.js';
import reactComponents from '../util/reactComponents.js';

const messages = {
  noDirectMutation: 'Do not mutate state directly. Use setState().',
};

function isThisStateMember(node) {
  return node.object.type === 'ThisExpression' && ast.getStaticName(node.property, node.computed) === 'state';
}

// `target` is whatever is written to or deleted: a member, a destructuring pattern, or a wrapper around either.
function mutatesThisState(target) {
  switch (target?.type) {
    case 'MemberExpression':
      return isThisStateMember(target) || mutatesThisState(target.object);
    case 'ArrayPattern':
      return target.elements.some(mutatesThisState);
    case 'ObjectPattern':
      return target.properties.some((property) => mutatesThisState(property.value ?? property));
    case 'AssignmentPattern':
      return mutatesThisState(target.left);
    case 'RestElement':
      return mutatesThisState(target.argument);
    case 'ChainExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return mutatesThisState(target.expression);
    default:
      return false;
  }
}

function getReactClass(context, node) {
  let current = node.parent;
  while (current) {
    if (current.type === 'ClassDeclaration' || current.type === 'ClassExpression') {
      return reactComponents.isReactComponentClass(context, current) ? current : null;
    }
    if (
      (current.type === 'FunctionDeclaration' || current.type === 'FunctionExpression') &&
      current.parent?.type !== 'MethodDefinition'
    ) {
      return null;
    }
    current = current.parent;
  }
  return null;
}

function isInConstructor(node, component) {
  let current = node.parent;
  while (current && current !== component) {
    if (current.parent === component.body && current.type === 'MethodDefinition') {
      return current.kind === 'constructor';
    }
    if (
      (current.type === 'ArrowFunctionExpression' ||
        current.type === 'FunctionDeclaration' ||
        current.type === 'FunctionExpression') &&
      current.parent?.type !== 'MethodDefinition'
    ) {
      return false;
    }
    current = current.parent;
  }
  return false;
}

/** @type {import('eslint').Rule.RuleModule} */
const exported = {
  meta: {
    docs: {
      description: 'Disallow direct mutation of this.state',
      category: 'correctness',
      recommended: true,
      url: docsUrl('no-direct-mutation-state'),
    },
    messages,
    schema: [],
  },

  create(context) {
    function reportIfStateMutation(node, target) {
      const component = getReactClass(context, node);
      if (!component || isInConstructor(node, component) || !mutatesThisState(target)) {
        return;
      }
      context.report({ messageId: 'noDirectMutation', node: target });
    }

    return {
      AssignmentExpression(node) {
        reportIfStateMutation(node, node.left);
      },
      UpdateExpression(node) {
        reportIfStateMutation(node, node.argument);
      },
      'UnaryExpression[operator="delete"]'(node) {
        reportIfStateMutation(node, node.argument);
      },
      'ForInStatement, ForOfStatement'(node) {
        reportIfStateMutation(node, node.left);
      },
    };
  },
};

export default exported;
export { exported as 'module.exports' };
