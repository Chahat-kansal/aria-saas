/**
 * db-shape scan (BROKEN-WRITES-1) — checks every supabase-js call in a file against a snapshot of
 * the live schema: missing tables and columns, values a CHECK constraint rejects, NOT NULL columns
 * an insert leaves out, onConflict targets with no matching unique index, and embeds with no FK.
 *
 *   npx tsx scripts/db-shape/scan.ts [path ...]      (default: src)
 *
 * schema.json is a snapshot. It is read from the live database, never written by hand; refresh the
 * tables you changed when a migration lands. A miss here is a lead, not a verdict: a value held in
 * a variable the scan cannot resolve is skipped, not guessed.
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

type Table = { c: string[]; req: string[]; gen?: string[]; uq?: string[]; ck?: Record<string, string[]>; fk?: Record<string, [string, string][]> }
export type Schema = Record<string, Table>
export type Finding = { file: string; line: number; table: string; op: string; problem: string }

const FILTERS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'not', 'contains', 'order', 'overlaps'])

export function loadSchema(): Schema {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'schema.json'), 'utf8')) as Schema
}

/** Split a PostgREST select on top-level commas. */
function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur)
  return out.map(x => x.trim()).filter(Boolean)
}

function unwrap(n: ts.Expression): ts.Expression {
  while (ts.isAsExpression(n) || ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n) || ts.isAwaitExpression(n)) n = n.expression
  return n
}

export function scanSource(file: string, text: string, schema: Schema): Finding[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found: Finding[] = []
  const add = (n: ts.Node, table: string, op: string, problem: string) =>
    found.push({ file, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, table, op, problem })

  /** The initialiser of the nearest `const name = …` that is in scope at `at`. */
  function resolve(id: ts.Identifier): ts.Expression | null {
    for (let scope: ts.Node | undefined = id.parent; scope; scope = scope.parent) {
      let hit: ts.Expression | null = null
      if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isCaseClause(scope)) {
        for (const st of scope.statements) {
          if (!ts.isVariableStatement(st)) continue
          for (const d of st.declarationList.declarations) {
            if (ts.isIdentifier(d.name) && d.name.text === id.text && d.initializer) hit = d.initializer
          }
        }
      }
      if (hit) return unwrap(hit)
      if ((ts.isFunctionLike(scope)) && scope.parameters.some(p => ts.isIdentifier(p.name) && p.name.text === id.text)) return null
    }
    return null
  }

  /** Every literal string an expression can be, or null when it can be something else too. */
  function strings(e: ts.Expression, deep = 0): string[] {
    e = unwrap(e)
    if (ts.isStringLiteralLike(e)) return [e.text]
    if (ts.isConditionalExpression(e)) return [...strings(e.whenTrue, deep), ...strings(e.whenFalse, deep)]
    if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) return [...strings(e.left, deep), ...strings(e.right, deep)]
    if (ts.isIdentifier(e) && deep < 3) { const r = resolve(e); return r ? strings(r, deep + 1) : [] }
    return []
  }

  function wholeString(e: ts.Expression, deep = 0): string | null {
    e = unwrap(e)
    if (ts.isStringLiteralLike(e)) return e.text
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const a = wholeString(e.left, deep), b = wholeString(e.right, deep)
      return a !== null && b !== null ? a + b : null
    }
    if (ts.isIdentifier(e) && deep < 3) { const r = resolve(e); return r ? wholeString(r, deep + 1) : null }
    return null
  }

  function checkSelect(n: ts.Node, table: string, sel: string) {
    const t = schema[table]
    if (!t) return
    for (const raw of splitTop(sel)) {
      const m = raw.match(/^([^()]*)\(([\s\S]*)\)$/)
      if (m) {
        const head = m[1].trim()
        const target = (head.includes(':') ? head.split(':')[1] : head).trim()
        const [rel, ...hints] = target.split('!')
        const hint = hints.find(h => h !== 'inner' && h !== 'left')
        if (!rel || target.startsWith('...')) continue
        if (rel === 'count' || rel === 'sum') continue
        let child = schema[rel] ? rel : null
        if (!child) child = Object.entries(t.fk ?? {}).find(([, list]) => list.some(([c]) => c === rel))?.[0] ?? null
        if (!child) { add(n, table, 'embed', `${rel} (no such table)`); continue }
        // `alias:actor_member_id(…)` names the foreign-key COLUMN, which picks the one link by itself.
        const links = child !== rel ? (t.fk?.[child] ?? []).filter(([c]) => c === rel) : [...(t.fk?.[child] ?? []), ...(schema[child]?.fk?.[table] ?? [])]
        if (!links.length) add(n, table, 'embed', `${rel} (no foreign key)`)
        else if (hint && !links.some(([c, name]) => c === hint || name === hint)) add(n, table, 'embed', `${rel}!${hint} (no such foreign key)`)
        else if (!hint && links.length > 1) add(n, table, 'embed', `${rel} (ambiguous: ${links.length} foreign keys)`)
        checkSelect(n, child, m[2])
        continue
      }
      const col = (/^[\w]+:(?!:)/.test(raw) ? raw.slice(raw.indexOf(':') + 1) : raw).split('::')[0].split('->')[0].split('.')[0].trim()
      if (col === '*' || !/^\w+$/.test(col) || col === 'count') continue
      if (!t.c.includes(col)) add(n, table, 'select', col)
    }
  }

  function checkValue(n: ts.Node, table: string, op: string, col: string, e: ts.Expression) {
    const allowed = schema[table]?.ck?.[col]
    if (!allowed) return
    for (const v of strings(e)) if (!allowed.includes(v)) add(n, table, op, `CHECK ${col}=${v}`)
  }

  /** Object literals a payload can be; `open` when a spread or a computed key hides some keys. */
  function objects(e: ts.Expression, deep = 0): { o: ts.ObjectLiteralExpression }[] {
    e = unwrap(e)
    if (ts.isObjectLiteralExpression(e)) return [{ o: e }]
    if (ts.isArrayLiteralExpression(e)) return e.elements.flatMap(x => (ts.isSpreadElement(x) ? objects(x.expression, deep) : objects(x, deep)))
    if (ts.isConditionalExpression(e)) return [...objects(e.whenTrue, deep), ...objects(e.whenFalse, deep)]
    if (ts.isBinaryExpression(e)) return [...objects(e.left, deep), ...objects(e.right, deep)]
    if (ts.isIdentifier(e) && deep < 4) { const r = resolve(e); return r ? objects(r, deep + 1) : [] }
    if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)) {
      if (['map', 'flatMap'].includes(e.expression.name.text) && e.arguments[0]) {
        const fn = unwrap(e.arguments[0])
        if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) {
          if (!ts.isBlock(fn.body)) return objects(fn.body, deep)
          const res: { o: ts.ObjectLiteralExpression }[] = []
          const visit = (x: ts.Node) => {
            if (ts.isReturnStatement(x) && x.expression) res.push(...objects(x.expression, deep + 1))
            else if (!ts.isFunctionLike(x)) ts.forEachChild(x, visit)
          }
          visit(fn.body)
          return res
        }
      }
      if (['filter', 'slice', 'concat'].includes(e.expression.name.text)) return objects(e.expression.expression, deep)
    }
    return []
  }

  function checkPayload(n: ts.Node, table: string, op: string, e: ts.Expression) {
    const t = schema[table]
    for (const { o } of objects(e)) {
      const keys = new Set<string>()
      let open = false
      const walk = (ob: ts.ObjectLiteralExpression) => {
        for (const p of ob.properties) {
          if (ts.isSpreadAssignment(p)) {
            const inner = objects(p.expression)
            const x = unwrap(p.expression)
            if (!inner.length || ts.isIdentifier(x)) open = true
            inner.forEach(i => walk(i.o))
            continue
          }
          if (!p.name || ts.isComputedPropertyName(p.name)) { open = true; continue }
          const key = (p.name as ts.Identifier | ts.StringLiteral).text
          keys.add(key)
          if (!t.c.includes(key)) add(p, table, op, key)
          else if (t.gen?.includes(key)) add(p, table, op, `${key} (generated column)`)
          if (ts.isPropertyAssignment(p)) checkValue(p, table, op, key, p.initializer)
          else if (ts.isShorthandPropertyAssignment(p)) checkValue(p, table, op, key, p.name)
        }
      }
      walk(o)
      if (op !== 'update' && !open) for (const r of t.req) if (!keys.has(r)) add(n, table, op, `NOT NULL ${r} not given`)
    }
  }

  const visit = (n: ts.Node) => {
    ts.forEachChild(n, visit)
    if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression) || n.expression.name.text !== 'from') return
    const arg = n.arguments[0]
    if (!arg) return
    const names = strings(arg)
    if (names.length !== 1) return
    const recv = n.expression.expression.getText(sf)
    if (/\bstorage$/.test(recv) || /^(Array|Buffer|Object|Uint8Array|Readable)$/.test(recv)) return
    const table = names[0]
    if (!/^\w+$/.test(table)) return
    if (!schema[table]) { add(n, table, 'from', 'TABLE missing'); return }
    // walk the chain outward
    let cur: ts.Node = n
    for (;;) {
      while (cur.parent && (ts.isAsExpression(cur.parent) || ts.isParenthesizedExpression(cur.parent) || ts.isNonNullExpression(cur.parent))) cur = cur.parent
      const pa = cur.parent
      if (!pa || !ts.isPropertyAccessExpression(pa) || pa.expression !== cur) break
      const call = pa.parent
      if (!call || !ts.isCallExpression(call) || call.expression !== pa) break
      const m = pa.name.text
      const a = call.arguments
      if (m === 'select' && a[0]) { const s = wholeString(a[0]); if (s !== null) checkSelect(call, table, s) }
      else if ((m === 'insert' || m === 'update' || m === 'upsert') && a[0]) {
        checkPayload(a[0], table, m, a[0])
        if (m === 'upsert') {
          const opt = a[1] && unwrap(a[1])
          const oc = opt && ts.isObjectLiteralExpression(opt) ? opt.properties.find(p => ts.isPropertyAssignment(p) && (p.name as ts.Identifier).text === 'onConflict') : undefined
          const s = oc && ts.isPropertyAssignment(oc) ? wholeString(oc.initializer) : null
          if (s) {
            const want = s.split(',').map(x => x.trim()).sort().join(',')
            const ok = (schema[table].uq ?? []).some(d => {
              const mm = d.match(/^\(([^()]*)\)( NULLS NOT DISTINCT)?$/) // partial or expression indexes cannot be a PostgREST target
              return mm && mm[1].split(',').map(x => x.trim().replace(/"/g, '')).sort().join(',') === want
            })
            if (!ok) add(a[1], table, m, `onConflict ${s} has no matching unique index`)
          }
        }
      } else if (FILTERS.has(m) && a[0]) {
        const c = wholeString(a[0])
        const foreign = a.some(x => ts.isObjectLiteralExpression(x) && /foreignTable|referencedTable/.test(x.getText(sf)))
        if (c && /^\w+$/.test(c) && !foreign) {
          if (!schema[table].c.includes(c)) add(call, table, m, c)
          else if (m === 'eq' && a[1]) checkValue(call, table, 'filter', c, a[1])
          else if (m === 'in' && a[1]) { const l = unwrap(a[1]); if (ts.isArrayLiteralExpression(l)) l.elements.forEach(x => checkValue(call, table, 'filter', c, x)) }
        } else if (c && /^\w+->/.test(c) && !schema[table].c.includes(c.split('->')[0])) add(call, table, m, c)
      }
      cur = call
    }
  }
  visit(sf)
  return found.sort((x, y) => x.line - y.line)
}

export function filesUnder(p: string): string[] {
  if (fs.statSync(p).isFile()) return [p]
  return fs.readdirSync(p, { withFileTypes: true }).flatMap(d => {
    const f = path.join(p, d.name)
    if (d.isDirectory()) return d.name === 'node_modules' ? [] : filesUnder(f)
    return /\.tsx?$/.test(d.name) && !/\.(test|eval|spec)\.tsx?$|\.d\.ts$/.test(d.name) ? [f] : []
  })
}

if (process.argv[1] && /db-shape[\\/]scan\.ts$/.test(process.argv[1])) {
  const schema = loadSchema()
  const roots = process.argv.slice(2).length ? process.argv.slice(2) : ['src']
  const all = roots.flatMap(filesUnder).flatMap(f => scanSource(f, fs.readFileSync(f, 'utf8'), schema))
  for (const f of all) console.log(`${f.file}:${f.line} ${f.table} ${f.op} ${f.problem}`)
  console.log(`${all.length} mismatches`)
  process.exitCode = all.length ? 1 : 0
}
