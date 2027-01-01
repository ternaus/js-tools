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
  'flatMap',
  'forEach',
  'map',
  'reduce',
  'some',
  'then',
]);
const PROMISE_METHODS = new Set(['catch', 'finally', 'then']);
const WRITE_METHODS = new Set(['DELETE', 'PATCH', 'POST', 'PUT']);

function unwrap(node) {
  let current = node;
  while (current?.type === 'ChainExpression' || current?.type.startsWith('TS')) {
    current = current.expression;
  }
  return current;
}

function enclosingFunction(node) {
  let current = node.parent;
  while (current && !ast.isFunction(current)) {
    current = current.parent;
  }
  return current;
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
  const target = unwrap(node);
  if (ast.isFunction(target)) {
    return target;
  }
  if (target?.type !== 'Identifier') {
    return null;
  }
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
  let value = unwrap(definition.node.init);
  if (FUNCTION_WRAPPERS.some((name) => reactImports.isReactCall(context, value, name))) {
    value = unwrap(value.arguments[0]);
  }
  return ast.isFunction(value) ? value : null;
}

/** Functions that run when `node` is evaluated: the callee itself and callbacks it is known to invoke. */
function getInvokedFunctions(context, node) {
  const callee = unwrap(node.callee);
  const method = callee.type === 'MemberExpression' ? ast.getStaticName(callee.property, callee.computed) : undefined;
  const runsArguments =
    node.type === 'NewExpression'
      ? getGlobalName(context, callee) === 'Promise'
      : CALLBACK_METHODS.has(method) ||
        SCHEDULERS.has(getGlobalName(context, callee)) ||
        reactImports.isReactCall(context, node, 'startTransition');
  const candidates = [...(node.type === 'CallExpression' ? [callee] : []), ...(runsArguments ? node.arguments : [])];
  return candidates.map((candidate) => resolveFunction(context, candidate)).filter(Boolean);
}

/** The value of a literal `method` option; undefined when the request has none or it is not static. */
function getRequestMethod(context, options) {
  let node = unwrap(options);
  if (node?.type === 'Identifier') {
    node = unwrap(reactImports.getConstantInitializer(context, node));
  }
  const property = node?.properties?.findLast(
    (candidate) => candidate.type === 'Property' && ast.getStaticName(candidate.key, candidate.computed) === 'method',
  );
  return property && ast.getStaticName(unwrap(property.value), true)?.toUpperCase();
}

function readsResponse(callback) {
  return Boolean(callback) && !(ast.isFunction(callback) && callback.params.length === 0);
}

/** Whether nothing reads what the call resolves to, so the request cannot be loading data. */
function isResponseDiscarded(node) {
  let current = node;
  while (true) {
    const parent = current.parent;
    switch (parent.type) {
      case 'ExpressionStatement':
        return true;
      case 'UnaryExpression':
        return parent.operator === 'void';
      case 'AwaitExpression':
      case 'ChainExpression':
      case 'ConditionalExpression':
      case 'LogicalExpression':
        current = parent;
        break;
      case 'MemberExpression': {
        const method = ast.getStaticName(parent.property, parent.computed);
        const call = parent.parent;
        if (!PROMISE_METHODS.has(method) || call.type !== 'CallExpression' || call.callee !== parent) {
          return false;
        }
        if (method === 'then' && readsResponse(call.arguments[0])) {
          return false;
        }
        current = call;
        break;
      }
      default:
        return parent.type.startsWith('TS') && isResponseDiscarded(parent);
    }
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
        isResponseDiscarded(node)
      );
    }

    function record(node) {
      const owner = enclosingFunction(node);
      if (!owner) {
        return;
      }
      if (node.type === 'CallExpression' && getGlobalName(context, unwrap(node.callee)) === 'fetch') {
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
