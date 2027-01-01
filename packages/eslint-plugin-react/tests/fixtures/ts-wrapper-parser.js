'use strict';

const { dirname } = require('node:path');

const espree = require(require.resolve('espree', { paths: [dirname(require.resolve('eslint/package.json'))] }));

// Stands in for a TypeScript parser: `__nonNull(x)` yields the node that `x!` parses to,
// and `__satisfies(x)` the one for `x satisfies T`.
const WRAPPERS = new Map([
  ['__nonNull', 'TSNonNullExpression'],
  ['__satisfies', 'TSSatisfiesExpression'],
]);
const visitorKeys = {
  ...espree.VisitorKeys,
  TSNonNullExpression: ['expression'],
  TSSatisfiesExpression: ['expression'],
};

function rewrite(node) {
  const type = node.type === 'CallExpression' && WRAPPERS.get(node.callee.name);
  if (type) {
    node.type = type;
    [node.expression] = node.arguments;
    delete node.callee;
    delete node.arguments;
    delete node.optional;
  }
  for (const key of visitorKeys[node.type] ?? []) {
    for (const child of [node[key]].flat()) {
      if (child) {
        rewrite(child);
      }
    }
  }
}

module.exports = {
  parseForESLint(code, options) {
    const ast = espree.parse(code, options);
    rewrite(ast);
    return { ast, visitorKeys };
  },
};
