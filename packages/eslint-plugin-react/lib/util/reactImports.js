import ast from './ast.js';

function getVariable(context, identifier) {
  let scope = context.sourceCode.getScope(identifier);

  while (scope) {
    const variable = scope.set.get(identifier.name);
    if (variable) {
      return variable;
    }
    scope = scope.upper;
  }

  return null;
}

// One scan per binding: a function or import can have as many references as the module has calls.
const reassignments = new WeakMap();

function isReassigned(variable) {
  if (!variable) {
    return false;
  }
  let reassigned = reassignments.get(variable);
  if (reassigned === undefined) {
    reassigned = variable.references.some((reference) => reference.isWrite() && !reference.init);
    reassignments.set(variable, reassigned);
  }
  return reassigned;
}

function getRequiredModule(context, init) {
  if (
    init?.type !== 'CallExpression' ||
    init.callee.type !== 'Identifier' ||
    init.callee.name !== 'require' ||
    init.arguments.length !== 1 ||
    init.arguments[0].type !== 'Literal' ||
    typeof init.arguments[0].value !== 'string'
  ) {
    return null;
  }

  const requireBinding = getVariable(context, init.callee);
  if (requireBinding?.defs?.length) {
    return null;
  }

  return init.arguments[0].value;
}

function getCommonJsBinding(context, definition, identifier) {
  const declarator = definition.node;
  const moduleName = getRequiredModule(context, declarator.init);
  if (!moduleName) {
    return null;
  }

  if (declarator.id.type === 'Identifier' && declarator.id.name === identifier.name) {
    return { imported: 'default', moduleName };
  }

  if (declarator.id.type !== 'ObjectPattern') {
    return null;
  }

  for (const property of declarator.id.properties) {
    if (
      property.type === 'Property' &&
      property.value.type === 'Identifier' &&
      property.value.name === identifier.name
    ) {
      return { imported: ast.getStaticName(property.key, property.computed), moduleName };
    }
  }

  return null;
}

function getImportBinding(context, identifier) {
  const definition = getVariable(context, identifier)?.defs?.[0];
  if (!definition) {
    return null;
  }

  if (definition.type === 'ImportBinding') {
    const specifier = definition.node;
    const moduleName = definition.parent.source.value;

    if (specifier.type === 'ImportSpecifier') {
      return { imported: specifier.imported.name ?? specifier.imported.value, moduleName };
    }
    if (specifier.type === 'ImportNamespaceSpecifier') {
      return { imported: '*', moduleName };
    }
    return { imported: 'default', moduleName };
  }

  if (definition.type === 'Variable') {
    return getCommonJsBinding(context, definition, identifier);
  }

  return null;
}

function isModuleObject(context, identifier, moduleName) {
  const binding = getImportBinding(context, identifier);
  return binding?.moduleName === moduleName && (binding.imported === '*' || binding.imported === 'default');
}

function isNamedImport(context, identifier, moduleName, importedName) {
  const binding = getImportBinding(context, identifier);
  return binding?.moduleName === moduleName && binding.imported === importedName;
}

function isModuleCall(context, node, moduleName, name) {
  if (node?.type !== 'CallExpression' || node.optional) {
    return false;
  }
  const callee = node.callee;
  const identifier = callee.type === 'Identifier' ? callee : callee.object;
  if (identifier?.type === 'Identifier' && isReassigned(getVariable(context, identifier))) {
    return false;
  }
  if (callee.type === 'Identifier') {
    return isNamedImport(context, callee, moduleName, name);
  }
  return (
    callee.type === 'MemberExpression' &&
    !callee.optional &&
    callee.object.type === 'Identifier' &&
    ast.getStaticName(callee.property, callee.computed) === name &&
    isModuleObject(context, callee.object, moduleName)
  );
}

function isReactCall(context, node, name) {
  return isModuleCall(context, node, 'react', name);
}

function isReactJsxElementName(context, node, name) {
  if (node.type === 'JSXIdentifier') {
    return isNamedImport(context, node, 'react', name);
  }
  return (
    node.type === 'JSXMemberExpression' &&
    node.object.type === 'JSXIdentifier' &&
    node.property.type === 'JSXIdentifier' &&
    node.property.name === name &&
    isModuleObject(context, node.object, 'react')
  );
}

function getConstantInitializer(context, identifier) {
  const definition = getVariable(context, identifier)?.defs?.[0];
  if (
    definition?.type === 'Variable' &&
    definition.parent.kind === 'const' &&
    definition.node.id.type === 'Identifier'
  ) {
    return definition.node.init;
  }
  return null;
}

const exported = {
  getVariable,
  isReassigned,
  getImportBinding,
  isModuleObject,
  isModuleCall,
  isNamedImport,
  isReactCall,
  isReactJsxElementName,
  getConstantInitializer,
};

export default exported;
export { exported as 'module.exports' };
