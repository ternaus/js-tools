import ast from '../util/ast.js';
import docsUrl from '../util/docsUrl.js';
import reactImports from '../util/reactImports.js';

const EFFECT_HOOKS = ['useEffect', 'useLayoutEffect'];
const FUNCTION_WRAPPERS = ['useCallback', 'useEffectEvent'];
const GLOBAL_OBJECTS = new Set(['globalThis', 'self', 'window']);
// Functions and methods that run a callback as part of the code that calls them. Event registration is absent on
// purpose: a handler runs when the event fires, not when the effect does.
const SCHEDULERS = new Set([
  'queueMicrotask',
  'requestAnimationFrame',
  'requestIdleCallback',
  'setInterval',
  'setTimeout',
]);
const CALLBACK_METHODS = new Set([
  'catch',
  'every',
  'filter',
  'finally',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'flatMap',
  'forEach',
  'map',
  'reduce',
  'reduceRight',
  'some',
  'sort',
  'then',
  'toSorted',
]);
const INDIRECT_CALLS = new Set(['apply', 'call']);
const PROMISE_METHODS = new Set(['catch', 'finally', 'then']);
const WRITE_METHODS = new Set(['DELETE', 'PATCH', 'POST', 'PUT']);

function unwrap(node) {
  let current = node;
  while (current?.type === 'ChainExpression' || current?.type.startsWith('TS')) {
    current = current.expression;
  }
  return current;
}

/** The function whose execution runs `node`; null at module level and in instance fields, which run on construction. */
function enclosingFunction(node) {
  let current = node;
  while (current.parent && !ast.isFunction(current.parent)) {
    const { parent } = current;
    if (/^(?:Accessor|Property)Definition$/u.test(parent.type) && !parent.static && parent.value === current) {
      return null;
    }
    current = parent;
  }
  return current.parent ?? null;
}

function isGlobal(context, identifier) {
  return !reactImports.getVariable(context, identifier)?.defs.length;
}

/** The name a callee has when it is a global, either bare or read from `window`, `globalThis` or `self`. */
function getGlobalName(context, callee) {
  if (callee.type === 'Identifier') {
    return isGlobal(context, callee) ? callee.name : undefined;
  }
  if (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    GLOBAL_OBJECTS.has(callee.object.name) &&
    isGlobal(context, callee.object)
  ) {
    return ast.getStaticName(callee.property, callee.computed);
  }
}

/** The function in this module that `node` evaluates to, or null when that cannot be proven. */
function resolveFunction(context, node) {
  let target = unwrap(node);
  if (target?.type === 'Identifier') {
    const variable = reactImports.getVariable(context, target);
    const definition = variable?.defs[0];
    if (!definition || reactImports.isReassigned(variable)) {
      return null;
    }
    if (definition.type === 'FunctionName') {
      return definition.node;
    }
    if (definition.type !== 'Variable' || definition.node.id.type !== 'Identifier') {
      return null;
    }
    target = unwrap(definition.node.init);
  }
  if (FUNCTION_WRAPPERS.some((name) => reactImports.isReactCall(context, target, name))) {
    target = unwrap(target.arguments[0]);
  }
  return ast.isFunction(target) ? target : null;
}

function getMethodName(node) {
  return node.type === 'MemberExpression' ? ast.getStaticName(node.property, node.computed) : undefined;
}

/** What a call actually runs: `load` for `load()`, `load.call()` and `load.apply()`. */
function getCalled(node) {
  const callee = unwrap(node.callee);
  return INDIRECT_CALLS.has(getMethodName(callee)) ? unwrap(callee.object) : callee;
}

/** Functions that run when `node` is evaluated: the called one and the callbacks it is known to invoke. */
function getInvokedFunctions(context, node) {
  const callee = unwrap(node.callee);
  const method = getMethodName(callee);
  const runsCallback =
    node.type === 'NewExpression'
      ? getGlobalName(context, callee) === 'Promise'
      : CALLBACK_METHODS.has(method) ||
        SCHEDULERS.has(getGlobalName(context, callee)) ||
        reactImports.isReactCall(context, node, 'startTransition');
  // Later arguments are data (`thisArg`, initial value, timer payload), except the rejection callback of `then`.
  const candidates = runsCallback ? node.arguments.slice(0, method === 'then' ? 2 : 1) : [];
  if (node.type === 'CallExpression') {
    candidates.push(getCalled(node));
  }
  return candidates.map((candidate) => resolveFunction(context, candidate)).filter(Boolean);
}

const optionObjects = new WeakMap();

/** Whether `identifier` is only ever handed to fetch, so nothing can change the object it names. */
function isOnlyFetchOptions(context, identifier) {
  const variable = reactImports.getVariable(context, identifier);
  if (!optionObjects.has(variable)) {
    const onlyFetch = variable?.references.every(({ identifier: use, init }) => {
      const call = use.parent;
      return (
        init ||
        (call.type === 'CallExpression' && call.arguments[1] === use && getGlobalName(context, call.callee) === 'fetch')
      );
    });
    optionObjects.set(variable ?? identifier, onlyFetch);
  }
  return optionObjects.get(variable);
}

/** The literal `method` a request is sure to use; undefined when there is none or something may override it. */
function getRequestMethod(context, options) {
  let node = unwrap(options);
  if (node?.type === 'Identifier' && isOnlyFetchOptions(context, node)) {
    node = unwrap(reactImports.getConstantInitializer(context, node));
  }
  for (const property of node?.properties?.toReversed() ?? []) {
    // A spread or a computed key that cannot be read may replace any earlier `method`.
    const name = property.type === 'Property' ? ast.getStaticName(property.key, property.computed) : undefined;
    if (name === undefined) {
      return;
    }
    if (name === 'method') {
      return ast.getStaticName(unwrap(property.value), true)?.toUpperCase();
    }
  }
}

/** Whether `then` hands the response to its success callback in a way that callback can see. */
function readsResponse(context, callback) {
  if (!callback || callback.value === null || (callback.name === 'undefined' && isGlobal(context, callback))) {
    return false;
  }
  const handler = resolveFunction(context, callback);
  if (!handler || handler.params.length > 0) {
    return true;
  }
  return (
    handler.type !== 'ArrowFunctionExpression' &&
    context.sourceCode.getScope(handler).set.get('arguments').references.length > 0
  );
}

/** Whether the value of `node` can only become the value of its parent, not steer it. */
function isPassedThrough(node) {
  const { parent } = node;
  if (parent.type === 'ConditionalExpression') {
    return parent.test !== node;
  }
  if (parent.type === 'LogicalExpression') {
    return parent.right === node;
  }
  return parent.type === 'AwaitExpression' || parent.type === 'ChainExpression' || parent.type.startsWith('TS');
}

/** Whether nothing reads what the call resolves to, so the request cannot be loading data. */
function isResponseDiscarded(context, node) {
  let current = node;
  while (true) {
    const { parent } = current;
    if (parent.type === 'ExpressionStatement') {
      return true;
    }
    if (parent.type === 'UnaryExpression') {
      return parent.operator === 'void';
    }
    if (isPassedThrough(current)) {
      current = parent;
      continue;
    }
    const call = parent.parent;
    const method = getMethodName(parent);
    if (!PROMISE_METHODS.has(method) || parent.object !== current || call.type !== 'CallExpression') {
      return false;
    }
    if (method === 'then' && readsResponse(context, call.arguments[0])) {
      return false;
    }
    current = call;
  }
}

/**
 * Extends `requests` from the functions that call fetch to every function that runs one of them. Each function is added
 * once, so the pass is linear in the size of the call graph and recursion terminates.
 */
function propagateRequests(requests, callers) {
  // A Map iterator also visits the entries added while it runs, which makes this a breadth-first search.
  for (const [callee, request] of requests) {
    for (const caller of callers.get(callee) ?? []) {
      if (!requests.has(caller)) {
        requests.set(caller, request);
      }
    }
  }
}

/** @type {import('eslint').Rule.RuleModule} */
const exported = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Disallow loading data with fetch inside useEffect and useLayoutEffect',
      recommended: false,
      url: docsUrl('no-fetch-in-effect'),
    },
    messages: {
      fetchInEffect:
        '{{hook}} loads data with fetch (line {{line}}). Load it in a Server Component, a framework loader, or a data library such as TanStack Query.',
    },
    schema: [
      {
        type: 'object',
        properties: { allowFireAndForgetWrites: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ allowFireAndForgetWrites: true }],
  },
  create(context) {
    const [{ allowFireAndForgetWrites }] = context.options;
    const requests = new Map();
    const callers = new Map();
    const effects = [];

    function addCaller(callee, caller) {
      const known = callers.get(callee);
      if (known) {
        known.push(caller);
      } else {
        callers.set(callee, [caller]);
      }
    }

    function isAllowedWrite(node) {
      return (
        allowFireAndForgetWrites &&
        WRITE_METHODS.has(getRequestMethod(context, node.arguments[1])) &&
        isResponseDiscarded(context, node)
      );
    }

    function record(node) {
      const owner = enclosingFunction(node);
      if (!owner) {
        return;
      }
      if (node.type === 'CallExpression' && getGlobalName(context, getCalled(node)) === 'fetch') {
        if (!(requests.has(owner) || isAllowedWrite(node))) {
          requests.set(owner, node);
        }
        return;
      }
      for (const callee of getInvokedFunctions(context, node)) {
        addCaller(callee, owner);
      }
    }

    return {
      NewExpression: record,
      CallExpression(node) {
        record(node);
        const hook = EFFECT_HOOKS.find((name) => reactImports.isReactCall(context, node, name));
        if (hook) {
          effects.push({ hook, node });
        }
      },
      'Program:exit'() {
        propagateRequests(requests, callers);
        for (const { hook, node } of effects) {
          const request = requests.get(resolveFunction(context, node.arguments[0]));
          if (request) {
            context.report({
              node: node.callee,
              messageId: 'fetchInEffect',
              data: { hook, line: request.loc.start.line },
            });
          }
        }
      },
    };
  },
};

export default exported;
export { exported as 'module.exports' };
