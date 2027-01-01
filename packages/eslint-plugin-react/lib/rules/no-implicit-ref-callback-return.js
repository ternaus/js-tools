import docsUrl from '../util/docsUrl.js';

function isSafeImplicitReturn(node) {
  return node.type === 'AssignmentExpression' || node.type === 'UpdateExpression';
}

/** @type {import('eslint').Rule.RuleModule} */
const exported = {
  meta: {
    docs: {
      category: 'Possible Errors',
      description: 'Disallow ref callbacks that implicitly return an assignment or update',
      recommended: true,
      url: docsUrl('no-implicit-ref-callback-return'),
    },
    fixable: 'code',
    messages: {
      implicitReturn: 'A ref callback must not implicitly return a value in React 19.',
    },
    schema: [],
  },

  create(context) {
    const sourceCode = context.sourceCode;

    // Turns the parentheses around the body into the braces of a block, leaving comments in place.
    function toBlockBody(fixer, arrow) {
      const body = arrow.body;
      const opening = [];
      const closing = [];
      let before = sourceCode.getTokenBefore(body);
      let after = sourceCode.getTokenAfter(body);
      while (before.value === '(' && after?.value === ')' && after.range[1] <= arrow.range[1]) {
        opening.push(before);
        closing.push(after);
        before = sourceCode.getTokenBefore(before);
        after = sourceCode.getTokenAfter(after);
      }

      // A statement cannot start with `{`: a destructuring assignment keeps one pair of parentheses.
      const [open, close] = sourceCode.getFirstToken(body).value === '{' ? ['{ (', ');'] : ['{ ', ';'];
      const outerOpening = opening.pop();
      const outerClosing = closing.pop();
      if (!outerOpening) {
        return [fixer.insertTextBefore(body, open), fixer.insertTextAfter(body, `${close} }`)];
      }
      return [
        fixer.replaceText(outerOpening, open),
        ...[...opening, ...closing].map((token) => fixer.remove(token)),
        fixer.insertTextAfter(body, close),
        fixer.replaceText(outerClosing, ' }'),
      ];
    }

    return {
      JSXAttribute(node) {
        if (
          node.name.type !== 'JSXIdentifier' ||
          node.name.name !== 'ref' ||
          node.value?.type !== 'JSXExpressionContainer' ||
          node.value.expression.type !== 'ArrowFunctionExpression' ||
          !isSafeImplicitReturn(node.value.expression.body)
        ) {
          return;
        }

        const arrow = node.value.expression;
        context.report({
          fix: (fixer) => toBlockBody(fixer, arrow),
          messageId: 'implicitReturn',
          node: arrow.body,
        });
      },
    };
  },
};

export default exported;
export { exported as 'module.exports' };
