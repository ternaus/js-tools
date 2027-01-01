import ast from './ast.js';
import reactImports from './reactImports.js';

const COMPONENT_NAME = /^_*[A-Z]/u;
const elementReturns = new WeakMap();

function canBeElement(context, node) {
  if (node?.type === 'ConditionalExpression') {
    return canBeElement(context, node.consequent) || canBeElement(context, node.alternate);
  }
  if (node?.type === 'LogicalExpression') {
    return canBeElement(context, node.right) || (node.operator !== '&&' && canBeElement(context, node.left));
  }
  if (node?.type === 'SequenceExpression') {
    return canBeElement(context, node.expressions.at(-1));
  }
  return (
    node?.type === 'JSXElement' ||
    node?.type === 'JSXFragment' ||
    reactImports.isReactCall(context, node, 'createElement')
  );
}

/** Whether the function returns JSX or the result of React's createElement. */
function functionReturnsElement(context, node) {
  if (!elementReturns.has(node)) {
    elementReturns.set(
      node,
      node.body.type === 'BlockStatement'
        ? ast.someEvaluatedNode(
            node.body,
            (current) => current.type === 'ReturnStatement' && canBeElement(context, current.argument),
          )
        : canBeElement(context, node.body),
    );
  }
  return elementReturns.get(node);
}

function isComponentWrapper(context, node) {
  return reactImports.isReactCall(context, node, 'memo') || reactImports.isReactCall(context, node, 'forwardRef');
}

function isFunctionComponent(context, node) {
  if (!ast.isFunction(node)) {
    return false;
  }

  const parent = node.parent;
  if (isComponentWrapper(context, parent) && parent.arguments[0] === node) {
    return true;
  }

  if (node.type === 'FunctionDeclaration') {
    return (
      (Boolean(node.id && COMPONENT_NAME.test(node.id.name)) || parent?.type === 'ExportDefaultDeclaration') &&
      functionReturnsElement(context, node)
    );
  }

  if (parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier') {
    return COMPONENT_NAME.test(parent.id.name) && functionReturnsElement(context, node);
  }

  return parent?.type === 'ExportDefaultDeclaration' && functionReturnsElement(context, node);
}

/** Whether the identifier is bound to a function, memo, or forwardRef component. */
function isComponentBinding(context, identifier) {
  const definition = reactImports.getVariable(context, identifier)?.defs?.[0];
  if (!definition) {
    return false;
  }

  if (definition.node.type === 'FunctionDeclaration') {
    return functionReturnsElement(context, definition.node);
  }

  const initializer = definition.node.type === 'VariableDeclarator' ? definition.node.init : null;
  if (isComponentWrapper(context, initializer)) {
    return true;
  }
  return (
    (initializer?.type === 'ArrowFunctionExpression' || initializer?.type === 'FunctionExpression') &&
    functionReturnsElement(context, initializer)
  );
}

function isReactComponentClass(context, node) {
  const superClass = node.superClass;
  if (!superClass) {
    return false;
  }

  if (superClass.type === 'Identifier') {
    return (
      reactImports.isNamedImport(context, superClass, 'react', 'Component') ||
      reactImports.isNamedImport(context, superClass, 'react', 'PureComponent')
    );
  }

  if (
    superClass.type !== 'MemberExpression' ||
    superClass.computed ||
    superClass.object.type !== 'Identifier' ||
    superClass.property.type !== 'Identifier'
  ) {
    return false;
  }

  return (
    (superClass.property.name === 'Component' || superClass.property.name === 'PureComponent') &&
    reactImports.isModuleObject(context, superClass.object, 'react')
  );
}

function isInsideReactComponent(context, node) {
  let current = node.parent;
  while (current) {
    if (isReactComponentClass(context, current) || isFunctionComponent(context, current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

const exported = {
  isComponentBinding,
  isFunctionComponent,
  isInsideReactComponent,
  isReactComponentClass,
};

export default exported;
export { exported as 'module.exports' };
