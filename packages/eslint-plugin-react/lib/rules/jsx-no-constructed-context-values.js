import docsUrl from '../util/docsUrl.js';
import elementProps from '../util/elementProps.js';
import reactComponents from '../util/reactComponents.js';
import reactImports from '../util/reactImports.js';

const messages = {
  withIdentifierMsg:
    "The '{{variableName}}' {{type}} (at line {{nodeLine}}) passed as the value prop to the Context provider (at line {{usageLine}}) changes every render. To fix this consider wrapping it in a useMemo hook.",
  withIdentifierMsgFunc:
    "The '{{variableName}}' {{type}} (at line {{nodeLine}}) passed as the value prop to the Context provider (at line {{usageLine}}) changes every render. To fix this consider wrapping it in a useCallback hook.",
  defaultMsg:
    'The {{type}} passed as the value prop to the Context provider (at line {{nodeLine}}) changes every render. To fix this consider wrapping it in a useMemo hook.',
  defaultMsgFunc:
    'The {{type}} passed as the value prop to the Context provider (at line {{nodeLine}}) changes every render. To fix this consider wrapping it in a useCallback hook.',
};

function isReactContext(context, node) {
  if (node?.type !== 'Identifier' && node?.type !== 'JSXIdentifier') {
    return false;
  }

  const definition = reactImports.getVariable(context, node)?.defs?.at(-1);
  return (
    definition?.node.type === 'VariableDeclarator' &&
    reactImports.isReactCall(context, definition.node.init, 'createContext')
  );
}

function isContextProvider(context, name) {
  return isReactContext(context, elementProps.getProviderContext(name));
}

const CONSTRUCTIONS = new Map([
  ['ObjectExpression', 'object'],
  ['ArrayExpression', 'array'],
  ['ArrowFunctionExpression', 'function expression'],
  ['FunctionExpression', 'function expression'],
  ['ClassExpression', 'class expression'],
  ['NewExpression', 'new expression'],
  ['JSXFragment', 'JSX fragment'],
  ['JSXElement', 'JSX element'],
]);
const WRAPPERS = new Set([
  'TypeCastExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

// The expressions whose value `node` can evaluate to, in the order they are tried.
function getOperands(node) {
  switch (node.type) {
    case 'ConditionalExpression':
      return [node.consequent, node.alternate];
    case 'LogicalExpression':
      return [node.left, node.right];
    case 'MemberExpression':
      return [node.object];
    case 'AssignmentExpression':
      return [node.right];
    default:
      return WRAPPERS.has(node.type) ? [node.expression] : [];
  }
}

// Searches with an explicit stack, because alias chains can be longer than the call stack.
// `usage` is the outermost node that refers to the construction indirectly.
function findConstruction(context, expression) {
  // Declarations already followed: meeting one again means a cycle or an initializer that constructs nothing.
  const seen = new Set();
  const pending = [{ node: expression }];

  while (pending.length > 0) {
    const { node, usage, assigned } = pending.pop();
    const found = (constructed, type, via = usage) => ({
      node: constructed,
      type: assigned ? 'assignment expression' : type,
      usage: via,
    });

    if (CONSTRUCTIONS.has(node.type)) {
      return found(node, CONSTRUCTIONS.get(node.type));
    }
    if (node.type === 'Literal' && node.regex) {
      return found(node, 'regular expression');
    }
    if (node.type === 'Identifier') {
      const definition = reactImports.getVariable(context, node)?.defs?.at(-1);
      if (definition?.type !== 'Variable' && definition?.type !== 'FunctionName') {
        continue;
      }
      if (definition.node.type === 'FunctionDeclaration') {
        return found(definition.node, 'function declaration', usage ?? node);
      }
      const initializer = definition.node.init;
      if (initializer && !seen.has(definition.node)) {
        seen.add(definition.node);
        pending.push({ node: initializer, usage: usage ?? node, assigned });
      }
      continue;
    }

    let via = usage;
    if (node.type === 'MemberExpression') {
      via ??= node.object;
    } else if (node.type === 'AssignmentExpression') {
      via ??= node;
    }
    const isAssigned = assigned || node.type === 'AssignmentExpression';
    for (const operand of getOperands(node).toReversed()) {
      pending.push({ node: operand, usage: via, assigned: isAssigned });
    }
  }

  return null;
}

/** @type {import('eslint').Rule.RuleModule} */
const exported = {
  meta: {
    docs: {
      description: 'Disallow Context provider values that change identity on every render',
      category: 'performance',
      recommended: true,
      url: docsUrl('jsx-no-constructed-context-values'),
    },
    messages,
    schema: [],
  },

  create(context) {
    function check(node, value) {
      if (!value || !reactComponents.isInsideReactComponent(context, node)) {
        return;
      }

      const construction = findConstruction(context, value);
      if (!construction) {
        return;
      }

      const data = { nodeLine: construction.node.loc.start.line, type: construction.type };
      let messageId = 'defaultMsg';
      if (construction.usage) {
        messageId = 'withIdentifierMsg';
        data.usageLine = construction.usage.loc.start.line;
        data.variableName = construction.usage.name;
      }
      if (construction.type === 'function expression' || construction.type === 'function declaration') {
        messageId += 'Func';
      }

      context.report({ data, messageId, node: construction.node });
    }

    return {
      JSXOpeningElement(node) {
        if (!isContextProvider(context, node.name)) {
          return;
        }

        const value = node.attributes.find(
          (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'value',
        )?.value;
        if (value?.type === 'JSXExpressionContainer') {
          check(node, value.expression);
        }
      },
      CallExpression(node) {
        if (reactImports.isReactCall(context, node, 'createElement') && isContextProvider(context, node.arguments[0])) {
          check(node, elementProps.getCreateElementProps(context, node.arguments[1])?.get('value'));
        }
      },
    };
  },
};

export default exported;
export { exported as 'module.exports' };
