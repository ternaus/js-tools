import ast from './ast.js';
import reactImports from './reactImports.js';

const COMPONENT_NAME = /^_*[A-Z]/u;
const jsxReturns = new WeakMap();

function canBeJsx(node) {
  if (node?.type === 'ConditionalExpression') {
    return canBeJsx(node.consequent) || canBeJsx(node.alternate);
  }
  if (node?.type === 'LogicalExpression') {
    return canBeJsx(node.right) || (node.operator !== '&&' && canBeJsx(node.left));
  }
  if (node?.type === 'SequenceExpression') {
    return canBeJsx(node.expressions.at(-1));
  }
  return node?.type === 'JSXElement' || node?.type === 'JSXFragment';
}

function functionReturnsJsx(node) {
  if (!jsxReturns.has(node)) {
    jsxReturns.set(
      node,
      node.body.type === 'BlockStatement'
        ? ast.someEvaluatedNode(
            node.body,
            (current) => current.type === 'ReturnStatement' && canBeJsx(current.argument),
          )
        : canBeJsx(node.body),
    );
  }
  return jsxReturns.get(node);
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
      functionReturnsJsx(node)
    );
  }

  if (parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier') {
    return COMPONENT_NAME.test(parent.id.name) && functionReturnsJsx(node);
  }

  return parent?.type === 'ExportDefaultDeclaration' && functionReturnsJsx(node);
}

/** Whether the identifier is bound to a function, memo, or forwardRef component. */
function isComponentBinding(context, identifier) {
  const definition = reactImports.getVariable(context, identifier)?.defs?.[0];
  if (!definition) {
    return false;
  }

  if (definition.node.type === 'FunctionDeclaration') {
    return functionReturnsJsx(definition.node);
  }

  const initializer = definition.node.type === 'VariableDeclarator' ? definition.node.init : null;
  if (isComponentWrapper(context, initializer)) {
    return true;
  }
  return (
    (initializer?.type === 'ArrowFunctionExpression' || initializer?.type === 'FunctionExpression') &&
    functionReturnsJsx(initializer)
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
