// Copied from admins-frontend/src/features/virtual-lab/core/schema/formula.ts. Keep both copies in sync.

/**
 * Tiny, safe formula language for computed table columns, e.g. "v / i" or
 * "(t / 20) ^ 2". Hand-written parser: numbers, column ids, + - * / ^,
 * parentheses and sqrt(). Nothing is ever passed to eval / Function.
 */

export type FormulaNode =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'neg'; arg: FormulaNode }
  | {
      kind: 'bin';
      op: '+' | '-' | '*' | '/' | '^';
      left: FormulaNode;
      right: FormulaNode;
    }
  | { kind: 'sqrt'; arg: FormulaNode };

export type ParsedFormula =
  { ok: true; ast: FormulaNode; identifiers: string[] } | { ok: false; error: string };

type Token =
  | { t: 'num'; v: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: '+' | '-' | '*' | '/' | '^' | '(' | ')' };

const MAX_LENGTH = 200;

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    if (c === ' ' || c === '\t') {
      i += 1;
      continue;
    }
    const num = /^(\d+(\.\d+)?|\.\d+)/.exec(src.slice(i));
    if (num) {
      tokens.push({ t: 'num', v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const ident = /^[a-z][a-z0-9_]*/i.exec(src.slice(i));
    if (ident) {
      tokens.push({ t: 'id', v: ident[0] });
      i += ident[0].length;
      continue;
    }
    if ('+-*/^()'.includes(c)) {
      tokens.push({ t: 'op', v: c as '+' | '-' | '*' | '/' | '^' | '(' | ')' });
      i += 1;
      continue;
    }
    throw new Error(`unexpected "${c}"`);
  }
  return tokens;
}

export function parseFormula(src: string): ParsedFormula {
  if (src.trim() === '') return { ok: false, error: 'is empty' };
  if (src.length > MAX_LENGTH)
    return {
      ok: false,
      error: `is longer than ${String(MAX_LENGTH)} characters`,
    };
  let tokens: Token[];
  try {
    tokens = tokenize(src);
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'cannot be read',
    };
  }
  let pos = 0;
  const identifiers = new Set<string>();
  const peek = () => tokens[pos];
  const isOp = (v: string) => {
    const tok = peek();
    return tok?.t === 'op' && tok.v === v;
  };

  const primary = (): FormulaNode => {
    const tok = peek();
    if (!tok) throw new Error('ends too early');
    if (tok.t === 'num') {
      pos += 1;
      return { kind: 'num', value: tok.v };
    }
    if (tok.t === 'id') {
      pos += 1;
      if (tok.v === 'sqrt') {
        if (!isOp('(')) throw new Error('sqrt needs brackets: sqrt(x)');
        pos += 1;
        const arg = expr();
        if (!isOp(')')) throw new Error('missing ")"');
        pos += 1;
        return { kind: 'sqrt', arg };
      }
      identifiers.add(tok.v);
      return { kind: 'var', name: tok.v };
    }
    if (tok.v === '(') {
      pos += 1;
      const inner = expr();
      if (!isOp(')')) throw new Error('missing ")"');
      pos += 1;
      return inner;
    }
    throw new Error(`unexpected "${tok.v}"`);
  };
  const unary = (): FormulaNode => {
    if (isOp('-')) {
      pos += 1;
      return { kind: 'neg', arg: unary() };
    }
    return primary();
  };
  const power = (): FormulaNode => {
    const base = unary();
    if (isOp('^')) {
      pos += 1;
      return { kind: 'bin', op: '^', left: base, right: power() };
    }
    return base;
  };
  const term = (): FormulaNode => {
    let left = power();
    while (isOp('*') || isOp('/')) {
      const op = (peek() as { v: '*' | '/' }).v;
      pos += 1;
      left = { kind: 'bin', op, left, right: power() };
    }
    return left;
  };
  const expr = (): FormulaNode => {
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = (peek() as { v: '+' | '-' }).v;
      pos += 1;
      left = { kind: 'bin', op, left, right: term() };
    }
    return left;
  };

  try {
    const ast = expr();
    if (pos < tokens.length) throw new Error(`unexpected "${String(tokens[pos]?.v)}"`);
    return { ok: true, ast, identifiers: [...identifiers] };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'cannot be read',
    };
  }
}

/** Evaluates a formula; null when a value is missing or the result isn't a finite number. */
export function evaluateFormula(
  ast: FormulaNode,
  values: Readonly<Record<string, number | null | undefined>>,
): number | null {
  const ev = (node: FormulaNode): number | null => {
    switch (node.kind) {
      case 'num':
        return node.value;
      case 'var':
        return values[node.name] ?? null;
      case 'neg': {
        const a = ev(node.arg);
        return a === null ? null : -a;
      }
      case 'sqrt': {
        const a = ev(node.arg);
        return a === null || a < 0 ? null : Math.sqrt(a);
      }
      case 'bin': {
        const l = ev(node.left);
        const r = ev(node.right);
        if (l === null || r === null) return null;
        switch (node.op) {
          case '+':
            return l + r;
          case '-':
            return l - r;
          case '*':
            return l * r;
          case '/':
            return r === 0 ? null : l / r;
          case '^':
            return l ** r;
        }
      }
    }
  };
  const result = ev(ast);
  return result !== null && Number.isFinite(result) ? result : null;
}
