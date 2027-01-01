const FUNCTION_TYPE = /^(?:ArrowFunctionExpression|FunctionDeclaration|FunctionExpression)$/u;
const NON_CHILD_KEYS = new Set(['parent', 'tokens', 'comments']);

function isFunction(node) {
  return FUNCTION_TYPE.test(node?.type);
}

/** The name a property key or member property spells out in the source, if it does. */
function getStaticName(key, computed) {
  if (key.type === 'Identifier') {
    return computed ? undefined : key.name;
  }
  if (key.type === 'Literal') {
    return typeof key.value === 'string' ? key.value : undefined;
  }
  return key.type === 'TemplateLiteral' && key.expressions.length === 0 ? key.quasis[0].value.cooked : undefined;
}

/** Whether `matches` holds for a node that runs together with `node`: function bodies and instance fields run later. */
function someEvaluatedNode(node, matches) {
  if (!node || typeof node !== 'object' || isFunction(node)) {
    return false;
  }
  if (matches(node)) {
    return true;
  }
  const deferred = node.type === 'PropertyDefinition' && !node.static;
  return Object.entries(node).some(([key, value]) => {
    if (NON_CHILD_KEYS.has(key) || (deferred && key === 'value')) {
      return false;
    }
    return Array.isArray(value)
      ? value.some((child) => someEvaluatedNode(child, matches))
      : someEvaluatedNode(value, matches);
  });
}

const exported = { getStaticName, isFunction, someEvaluatedNode };
export default exported;
export { exported as 'module.exports' };
