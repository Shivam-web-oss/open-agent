import { derivative, parse, polynomialRoot, simplify } from 'mathjs';
import { tool } from 'langchain';
import { z } from 'zod';

const functions = new Set(['sin', 'cos', 'tan', 'log', 'exp', 'sqrt']);
const operators = new Set(['+', '-', '*', '/', '^']);

function validate(node: { type: string; [key: string]: unknown }, variable: string): void {
  if (node.type === 'ConstantNode') return;
  if (node.type === 'SymbolNode') {
    if (node.name !== variable && !functions.has(String(node.name))) throw new Error(`Unknown symbol: ${String(node.name)}`);
    return;
  }
  if (node.type === 'OperatorNode') {
    if (!operators.has(String(node.op))) throw new Error(`Operator is not allowed: ${String(node.op)}`);
    for (const arg of node.args as Array<{ type: string; [key: string]: unknown }>) validate(arg, variable);
    return;
  }
  if (node.type === 'ParenthesisNode') return validate(node.content as { type: string; [key: string]: unknown }, variable);
  if (node.type === 'FunctionNode') {
    const fn = node.fn as { type?: string; name?: string };
    if (fn.type !== 'SymbolNode' || !functions.has(String(fn.name))) throw new Error('Only the documented functions are allowed');
    for (const arg of node.args as Array<{ type: string; [key: string]: unknown }>) validate(arg, variable);
    return;
  }
  throw new Error(`Expression node is not allowed: ${node.type}`);
}

function cleanExpression(expression: string): string {
  const match = expression.match(/^\s*(.*?)\s*=\s*0\s*$/);
  return match?.[1] ?? expression;
}

function roots(expression: string, variable: string): string {
  const node = parse(cleanExpression(expression));
  validate(node as unknown as { type: string; [key: string]: unknown }, variable);
  const values = [-2, -1, 0, 1, 2].map((value) => Number(node.evaluate({ [variable]: value })));
  if (values.some((value) => !Number.isFinite(value))) throw new Error('Roots require a polynomial with numeric coefficients');
  const third = values[0] - 4 * values[1] + 6 * values[2] - 4 * values[3] + values[4];
  if (Math.abs(third) > 1e-7) throw new Error('Roots require a polynomial of degree 1 to 3');
  const c0 = values[2];
  const c3 = (values[4] - values[0] - 2 * (values[3] - values[1])) / 12;
  const c1 = (values[3] - values[1]) / 2 - c3;
  const c2 = (values[3] + values[1]) / 2 - c0;
  const coefficients = [c0, c1, c2, c3];
  while (coefficients.length > 1 && Math.abs(coefficients.at(-1)!) < 1e-7) coefficients.pop();
  if (coefficients.length < 2) throw new Error('Roots require a polynomial of degree 1 to 3');
  const result = coefficients.length === 2
    ? polynomialRoot(coefficients[0], coefficients[1])
    : coefficients.length === 3
      ? polynomialRoot(coefficients[0], coefficients[1], coefficients[2])
      : polynomialRoot(coefficients[0], coefficients[1], coefficients[2], coefficients[3]);
  return result.map((root) => typeof root === 'number' ? root.toFixed(6) : `${root.re.toFixed(6)} ${root.im < 0 ? '-' : '+'} ${Math.abs(root.im).toFixed(6)}i`).join(', ');
}

export default tool(
  ({ operation, expression, variable }) => {
    try {
      const node = parse(cleanExpression(expression));
      validate(node as unknown as { type: string; [key: string]: unknown }, variable);
      if (operation === 'roots') return roots(expression, variable);
      return (operation === 'derivative' ? derivative(node, variable) : simplify(node)).toString();
    } catch (error) {
      throw new Error(`Unable to perform ${operation}: ${error instanceof Error ? error.message : String(error)}`);
    }
  },
  {
    name: 'algebra',
    description: 'Simplifies expressions, finds derivatives, or finds polynomial roots; use it for symbolic algebra questions.',
    schema: z.object({
      operation: z.enum(['simplify', 'derivative', 'roots']).describe('Algebra operation, e.g. derivative'),
      expression: z.string().min(1).max(200).describe('Expression to process, e.g. x^2 + 3*x'),
      variable: z.string().regex(/^[A-Za-z]$/).default('x').describe('Single-letter variable, e.g. x'),
    }),
  },
);
