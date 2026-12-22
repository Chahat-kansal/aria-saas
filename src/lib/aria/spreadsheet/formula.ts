/**
 * GAPS-1 (C5 / D4) — A SMALL FORMULA CHECKER AND CALCULATOR. Two jobs:
 *   1. A formula the model wrote goes into the owner's workbook only if it parses here: arithmetic,
 *      comparisons and the functions below, on cells of the same workbook. No links, no web calls.
 *   2. Its result is worked out in code and saved beside it, because a phone's file preview shows the saved
 *      result and never calculates. Excel and Sheets recalculate as usual when a cell changes.
 */
export type Cell = number | string | null
/** Reads a cell's value. `sheet` is null for the formula's own sheet. Throws when the sheet does not exist. */
export type Lookup = (sheet: string | null, col: number, row: number) => Cell

const FUNCS = ['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'ROUND', 'ABS', 'IF', 'SUMPRODUCT'] as const
type Fn = (typeof FUNCS)[number]
type Tok = { t: 'num'; v: number } | { t: 'str'; v: string } | { t: 'op'; v: string } | { t: 'fn'; v: Fn } | { t: 'ref'; sheet: string | null; a: [number, number]; b: [number, number] | null }

export function colNumber(letters: string): number { return [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) }
export function colLetters(n: number): string { let s = ''; while (n > 0) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26) } return s }

function tokens(src: string): Tok[] {
  const out: Tok[] = []
  let s = src
  const eat = (re: RegExp) => { const m = re.exec(s); if (m) s = s.slice(m[0].length); return m }
  while ((s = s.trimStart())) {
    let m
    if ((m = eat(/^(?:'([^'\[\]]{1,31})'!|([A-Za-z][A-Za-z0-9_]{0,30})!)?\$?([A-Z]{1,2})\$?(\d{1,5})(?::\$?([A-Z]{1,2})\$?(\d{1,5}))?(?![A-Za-z0-9_(])/))) {
      out.push({ t: 'ref', sheet: m[1] ?? m[2] ?? null, a: [colNumber(m[3]), Number(m[4])], b: m[5] ? [colNumber(m[5]), Number(m[6])] : null })
    } else if ((m = eat(/^\d+(?:\.\d+)?%?/))) out.push({ t: 'num', v: m[0].endsWith('%') ? Number(m[0].slice(0, -1)) / 100 : Number(m[0]) })
    else if ((m = eat(/^"([^"]{0,60})"/))) out.push({ t: 'str', v: m[1] })
    else if ((m = eat(/^([A-Z]+)(?=\()/i))) {
      const f = m[1].toUpperCase()
      if (!(FUNCS as readonly string[]).includes(f)) throw new Error('the function ' + f + ' is not allowed')
      out.push({ t: 'fn', v: f as Fn })
    } else if ((m = eat(/^(<=|>=|<>|[-+*/(),<>=])/))) out.push({ t: 'op', v: m[0] })
    else throw new Error('cannot read "' + s.slice(0, 12) + '"')
  }
  return out
}

type Val = Cell | Cell[]
const num = (v: Val): number => {
  if (Array.isArray(v)) throw new Error('a range needs SUM or another function around it')
  if (v === null || v === '') return 0
  if (typeof v !== 'number') throw new Error('"' + v + '" is not a number')
  return v
}
const nums = (vs: Val[]): number[] => vs.flatMap(v => (Array.isArray(v) ? v : [v])).filter((v): v is number => typeof v === 'number')

/** Evaluate `=…`. Throws with a plain reason when it is not allowed or does not work out. */
export function evaluate(formula: string, get: Lookup): number | string {
  if (!formula.startsWith('=') || formula.length > 400) throw new Error('not a formula')
  const ts = tokens(formula.slice(1))
  let i = 0
  const isOp = (v: string) => { const t = ts[i]; return t?.t === 'op' && t.v === v }
  const need = (v: string) => { if (!isOp(v)) throw new Error('expected "' + v + '"'); i++ }
  const compare = (): Val => {
    const l = sum()
    const t = ts[i]
    if (t?.t === 'op' && ['<', '>', '=', '<=', '>=', '<>'].includes(t.v)) {
      i++
      const r = sum(), a = l as Cell, b = r as Cell
      const cmp = t.v === '=' ? a === b : t.v === '<>' ? a !== b : t.v === '<' ? num(a) < num(b) : t.v === '>' ? num(a) > num(b) : t.v === '<=' ? num(a) <= num(b) : num(a) >= num(b)
      return cmp ? 1 : 0
    }
    return l
  }
  const sum = (): Val => { let l = product(); while (isOp('+') || isOp('-')) { const o = (ts[i++] as { v: string }).v; const r = product(); l = o === '+' ? num(l) + num(r) : num(l) - num(r) } return l }
  const product = (): Val => {
    let l = unary()
    while (isOp('*') || isOp('/')) {
      const o = (ts[i++] as { v: string }).v; const r = num(unary())
      if (o === '/' && r === 0) throw new Error('it divides by zero')
      l = o === '*' ? num(l) * r : num(l) / r
    }
    return l
  }
  const unary = (): Val => { if (isOp('-')) { i++; return -num(unary()) } if (isOp('+')) { i++; return unary() } return atom() }
  const atom = (): Val => {
    const t = ts[i++]
    if (!t) throw new Error('it stops too early')
    if (t.t === 'num' || t.t === 'str') return t.v
    if (t.t === 'ref') {
      if (!t.b) return get(t.sheet, t.a[0], t.a[1])
      const cells: Cell[] = []
      for (let r = Math.min(t.a[1], t.b[1]); r <= Math.max(t.a[1], t.b[1]); r++) for (let c = Math.min(t.a[0], t.b[0]); c <= Math.max(t.a[0], t.b[0]); c++) cells.push(get(t.sheet, c, r))
      return cells
    }
    if (t.t === 'op' && t.v === '(') { const v = compare(); need(')'); return v }
    if (t.t === 'fn') {
      need('(')
      const args: Val[] = []
      if (!isOp(')')) { args.push(compare()); while (isOp(',')) { i++; args.push(compare()) } }
      need(')')
      const ns = nums(args)
      switch (t.v) {
        case 'SUM': return ns.reduce((a, b) => a + b, 0)
        case 'COUNT': return ns.length
        case 'AVERAGE': if (!ns.length) throw new Error('there is nothing to average'); return ns.reduce((a, b) => a + b, 0) / ns.length
        case 'MIN': return ns.length ? Math.min(...ns) : 0
        case 'MAX': return ns.length ? Math.max(...ns) : 0
        case 'ABS': return Math.abs(num(args[0] ?? null))
        case 'ROUND': { const f = 10 ** Math.trunc(num(args[1] ?? 0)); return Math.round((num(args[0] ?? null) + Number.EPSILON) * f) / f }
        case 'IF': if (args.length !== 3) throw new Error('IF needs three parts'); return num(args[0]) ? (args[1] as Cell) ?? 0 : (args[2] as Cell) ?? 0
        case 'SUMPRODUCT': {
          const cols = args.map(a => (Array.isArray(a) ? a : [a]))
          if (new Set(cols.map(c => c.length)).size > 1) throw new Error('the ranges are different sizes')
          return (cols[0] ?? []).reduce<number>((n, _, k) => n + cols.reduce((p, c) => p * (typeof c[k] === 'number' ? c[k] as number : 0), 1), 0)
        }
      }
    }
    throw new Error('it is not a complete formula')
  }
  const v = compare()
  if (i !== ts.length) throw new Error('there is something extra at the end')
  if (Array.isArray(v)) throw new Error('a range needs SUM or another function around it')
  if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('the result is not a number')
  return v ?? 0
}
