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

function isReactCreateContextCall(context, node) {
  if (node?.type !== 'CallExpression') {
    return false;
  }

  if (node.callee.type === 'Identifier') {
    return reactImports.isNamedImport(context, node.callee, 'react', 'createContext');
  }

  return (
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.object.type === 'Identifier' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'createContext' &&
    reactImports.isModuleObject(context, node.callee.object, 'react')
  );
}

function isReactContext(context, node) {
  if (node?.type !== 'Identifier' && node?.type !== 'JSXIdentifier') {
    return false;
  }

  const definition = reactImports.getVariable(context, node)?.defs?.at(-1);
  return definition?.node.type === 'VariableDeclarator' && isReactCreateContextCall(context, definition.node.init);
}

function isContextProvider(context, name) {
  return isReactContext(context, elementProps.getProviderContext(name));
}

// `seen` holds the declarations already followed. A construction found through one ends the search,
// so meeting it again means a cycle or an initializer that constructs nothing.
function isConstruction(context, node, seen = new Set()) {
  switch (node.type) {
    case 'Literal':
      return node.regex === undefined || node.regex === null ? null : { node, type: 'regular expression' };
    case 'Identifier': {
      const definition = reactImports.getVariable(context, node)?.defs?.at(-1);
      if (!definition || (definition.type !== 'Variable' && definition.type !== 'FunctionName')) {
        return null;
      }
      if (definition.node.type === 'FunctionDeclaration') {
        return { node: definition.node, type: 'function declaration', usage: node };
      }
      const initializer = definition.node.init;
      if (!initializer || seen.has(definition.node)) {
        return null;
      }
      seen.add(definition.node);
      const construction = isConstruction(context, initializer, seen);
      return construction ? { ...construction, usage: node } : null;
    }
    case 'ObjectExpression':
      return { node, type: 'object' };
    case 'ArrayExpression':
      return { node, type: 'array' };
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
      return { node, type: 'function expression' };
    case 'ClassExpression':
      return { node, type: 'class expression' };
    case 'NewExpression':
      return { node, type: 'new expression' };
    case 'ConditionalExpression':
      return isConstruction(context, node.consequent, seen) || isConstruction(context, node.alternate, seen);
    case 'LogicalExpression':
      return isConstruction(context, node.left, seen) || isConstruction(context, node.right, seen);
    case 'MemberExpression': {
      const construction = isConstruction(context, node.object, seen);
      return construction ? { ...construction, usage: node.object } : null;
    }
    case 'JSXFragment':
      return { node, type: 'JSX fragment' };
    case 'JSXElement':
      return { node, type: 'JSX element' };
    case 'AssignmentExpression': {
      const construction = isConstruction(context, node.right, seen);
      return construction ? { ...construction, type: 'assignment expression', usage: node } : null;
    }
    case 'TypeCastExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return isConstruction(context, node.expression, seen);
    default:
      return null;
  }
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

      const construction = isConstruction(context, value);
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
