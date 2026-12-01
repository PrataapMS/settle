// Metric expressions (docs/03, Metric expressions): a hand-written tokenizer and recursive-descent
// parser. Nothing here uses `eval` or `Function`; identifiers are looked up as own properties of
// the scope only.
//
//   expr   := term (('+' | '-') term)*
//   term   := factor (('*' | '/') factor)*
//   factor := number | identifier | identifier '(' expr (',' expr)* ')' | '(' expr ')' | '-' factor

export class ExprError extends Error {
  override name = 'ExprError'
}

const FUNCTIONS = { pmt: 3, min: 2, max: 2 } as const
type FunctionName = keyof typeof FUNCTIONS

export type Expr =
  | { kind: 'num'; value: number }
  | { kind: 'id'; name: string }
  | { kind: 'neg'; arg: Expr }
  | { kind: 'bin'; op: '+' | '-' | '*' | '/'; left: Expr; right: Expr }
  | { kind: 'call'; fn: FunctionName; args: Expr[] }

type Token =
  { kind: 'num'; value: number } | { kind: 'id'; name: string } | { kind: 'op'; op: string }

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|([a-z_][a-z0-9_]*)|(.))/gy

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  TOKEN.lastIndex = 0
  for (let m = TOKEN.exec(src); m !== null && m[0] !== ''; m = TOKEN.exec(src)) {
    const [, num, name, op] = m
    if (num !== undefined) tokens.push({ kind: 'num', value: Number(num) })
    else if (name !== undefined) tokens.push({ kind: 'id', name })
    else if (op !== undefined && op.trim() !== '') {
      if (!'+-*/(),'.includes(op)) throw new ExprError(`unexpected character '${op}'`)
      tokens.push({ kind: 'op', op })
    }
  }
  return tokens
}

function isFunction(name: string): name is FunctionName {
  return Object.hasOwn(FUNCTIONS, name)
}

/** Parses an expression; throws `ExprError` on any syntax or arity error. */
export function parseExpr(src: string): Expr {
  const tokens = tokenize(src)
  let pos = 0
  const isOp = (op: string) => {
    const t = tokens[pos]
    return t?.kind === 'op' && t.op === op
  }
  const fail = (): never => {
    throw new ExprError(`parse error at token ${pos + 1}`)
  }
  const expectOp = (op: string) => {
    if (!isOp(op)) fail()
    pos++
  }

  const factor = (): Expr => {
    const t = tokens[pos]
    if (t === undefined) return fail()
    if (t.kind === 'num') {
      pos++
      return { kind: 'num', value: t.value }
    }
    if (t.kind === 'id') {
      pos++
      if (!isOp('(')) return { kind: 'id', name: t.name }
      if (!isFunction(t.name)) throw new ExprError(`unknown function ${t.name}`)
      pos++
      const args = [add()]
      while (isOp(',')) {
        pos++
        args.push(add())
      }
      expectOp(')')
      const arity = FUNCTIONS[t.name]
      if (args.length !== arity)
        throw new ExprError(`${t.name} takes ${arity} arguments, got ${args.length}`)
      return { kind: 'call', fn: t.name, args }
    }
    if (t.op === '(') {
      pos++
      const inner = add()
      expectOp(')')
      return inner
    }
    if (t.op === '-') {
      pos++
      return { kind: 'neg', arg: factor() }
    }
    return fail()
  }

  const term = (): Expr => {
    let left = factor()
    while (isOp('*') || isOp('/')) {
      const op = (tokens[pos++] as { op: '*' | '/' }).op
      left = { kind: 'bin', op, left, right: factor() }
    }
    return left
  }

  const add = (): Expr => {
    let left = term()
    while (isOp('+') || isOp('-')) {
      const op = (tokens[pos++] as { op: '+' | '-' }).op
      left = { kind: 'bin', op, left, right: term() }
    }
    return left
  }

  const tree = add()
  if (pos !== tokens.length) throw new ExprError('unexpected trailing tokens')
  return tree
}

/** The variables an expression reads (not function names), in order of first use. */
export function identifiers(src: string | Expr): string[] {
  const found = new Set<string>()
  const walk = (e: Expr): void => {
    if (e.kind === 'id') found.add(e.name)
    else if (e.kind === 'neg') walk(e.arg)
    else if (e.kind === 'bin') {
      walk(e.left)
      walk(e.right)
    } else if (e.kind === 'call') e.args.forEach(walk)
  }
  walk(typeof src === 'string' ? parseExpr(src) : src)
  return [...found]
}

/**
 * Monthly instalment of an amortising loan. r = rate_pct ÷ 1200, n = years × 12; null if n ≤ 0;
 * principal ÷ n if r = 0.
 */
export function pmt(ratePct: number, years: number, principal: number): number | null {
  const r = ratePct / 1200
  const n = years * 12
  if (n <= 0) return null
  if (r === 0) return principal / n
  const g = (1 + r) ** n
  return (principal * r * g) / (g - 1)
}

/**
 * Evaluates an expression over `scope`. The result is null if any referenced value is null or a
 * division by zero occurs. Throws `ExprError` for syntax errors and identifiers not in `scope`.
 */
export function evaluate(
  src: string | Expr,
  scope: Readonly<Record<string, number | null>>,
): number | null {
  const tree = typeof src === 'string' ? parseExpr(src) : src
  for (const name of identifiers(tree)) {
    if (!Object.hasOwn(scope, name)) throw new ExprError(`unknown identifier ${name}`)
  }

  const value = (e: Expr): number | null => {
    switch (e.kind) {
      case 'num':
        return e.value
      case 'id':
        return scope[e.name] ?? null
      case 'neg': {
        const v = value(e.arg)
        return v === null ? null : -v
      }
      case 'bin': {
        const left = value(e.left)
        const right = value(e.right)
        if (left === null || right === null) return null
        if (e.op === '+') return left + right
        if (e.op === '-') return left - right
        if (e.op === '*') return left * right
        return right === 0 ? null : left / right
      }
      case 'call': {
        const args = e.args.map(value)
        if (args.some((a) => a === null)) return null
        const [a, b, c] = args as number[]
        if (e.fn === 'pmt') return pmt(a!, b!, c!)
        return e.fn === 'min' ? Math.min(a!, b!) : Math.max(a!, b!)
      }
    }
  }
  return value(tree)
}
