/**
 * db-shape scan (BROKEN-WRITES-1) — checks every supabase-js call in a file against a snapshot of
 * the live schema: missing tables and columns, values a CHECK constraint rejects, NOT NULL columns
 * an insert leaves out, onConflict targets with no matching unique index, and embeds with no FK.
 *
 *   npx tsx scripts/db-shape/scan.ts [path ...]            (default: src)
 *   npx tsx scripts/db-shape/scan.ts --errors [path ...]   calls whose error nobody reads
 *
 *   npx tsx scripts/db-shape/scan.ts --unpaged [path ...]  reads of a growing table that stop at 1,000 rows
 *
 * schema.json is a snapshot. It is read from the live database, never written by hand; refresh it
 * with build-snapshot.ts when a migration lands. A miss here is a lead, not a verdict: a value held in
 * a variable the scan cannot resolve is skipped, not guessed.
 *
 * COLUMN-TRUTH added: a query kept in a variable and filtered later, objects filled in key by key, constants
 * imported from another file, helpers called as run('table', q => q.eq(…)), .or() and .match(), filters on an
 * embedded table, rpc names and arguments, literals of the wrong type, null into a NOT NULL column, and
 * (scanErrors) a call whose error nobody reads or that is never sent at all.
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

type Table = { c: string[]; req: string[]; nn?: string[]; ty?: Record<string, string>; gen?: string[]; uq?: string[]; ck?: Record<string, string[]>; fk?: Record<string, [string, string][]> }
export type Schema = Record<string, Table>
export type Finding = { file: string; line: number; table: string; op: string; problem: string }

const FILTERS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'not', 'contains', 'containedBy', 'filter', 'textSearch', 'order', 'overlaps', 'rangeGt', 'rangeLt', 'rangeGte', 'rangeLte'])
const COMPARES = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte'])
type Functions = Record<string, { args: string[]; need: number }[]>

export function loadFunctions(): Functions {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'functions.json'), 'utf8')) as Functions
}
let functions: Functions | null = null

const parsed = new Map<string, ts.SourceFile | null>()
function parse(file: string): ts.SourceFile | null {
  if (!parsed.has(file)) {
    parsed.set(file, fs.existsSync(file) ? ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS) : null)
  }
  return parsed.get(file) ?? null
}
/** The file an import points at: '@/x' is src/x, './x' is beside the importer. */
function importedFile(from: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? path.join('src', spec.slice(2)) : spec.startsWith('.') ? path.join(path.dirname(from), spec) : null
  if (!base) return null
  return [base + '.ts', base + '.tsx', path.join(base, 'index.ts'), base].find(f => /\.tsx?$/.test(f) && fs.existsSync(f)) ?? null
}

/** Why the database would refuse this literal for a column of this type family, or null. */
function wrongType(fam: string | undefined, v: string | number | boolean): string | null {
  if (!fam) return null
  const s = String(v)
  const ok = fam === 'i' ? /^-?\d+$/.test(s) : fam === 'n' ? s !== '' && !Number.isNaN(Number(s)) && typeof v !== 'boolean'
    : fam === 'u' ? /^[0-9a-f]{8}(-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$/i.test(s) : fam === 'b' ? /^(true|false|t|f)$/.test(s)
    : /^(now|today|infinity)/.test(s) || (typeof v === 'string' && (/^\d\d:\d\d/.test(s) || !Number.isNaN(Date.parse(s))))
  return ok ? null : { i: 'whole number', n: 'number', u: 'uuid', b: 'true/false', t: 'date' }[fam] ?? null
}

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
    return imported(id)
  }

  function imported(id: ts.Identifier): ts.Expression | null {
    const from = id.getSourceFile()
    for (const st of from.statements) {
      if (!ts.isImportDeclaration(st) || !st.importClause?.namedBindings || !ts.isNamedImports(st.importClause.namedBindings)) continue
      const el = st.importClause.namedBindings.elements.find(x => x.name.text === id.text)
      if (!el) continue
      const target = importedFile(from.fileName, (st.moduleSpecifier as ts.StringLiteral).text)
      const other = target && parse(target)
      if (!other) return null
      const want = (el.propertyName ?? el.name).text
      for (const s of other.statements) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === want && d.initializer) return unwrap(d.initializer)
      }
      return null
    }
    return null
  }

  /** `const name = …` or `let name` in scope at `id`, with the block it belongs to. */
  function declaration(id: ts.Identifier): { d: ts.VariableDeclaration; scope: ts.Node } | null {
    for (let scope: ts.Node | undefined = id.parent; scope; scope = scope.parent) {
      if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isCaseClause(scope)) {
        for (const st of scope.statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.name.text === id.text) return { d, scope }
        }
      }
      if (ts.isFunctionLike(scope) && scope.parameters.some(p => ts.isIdentifier(p.name) && p.name.text === id.text)) return null
    }
    return null
  }

  /** Every use of that variable (a shadowing declaration of the same name is not followed). */
  function uses(id: ts.Identifier): ts.Identifier[] {
    const at = declaration(id)
    if (!at) return []
    const out: ts.Identifier[] = []
    const go = (n: ts.Node) => {
      if (ts.isIdentifier(n) && n.text === id.text && n !== at.d.name && declaration(n)?.d === at.d) out.push(n)
      ts.forEachChild(n, go)
    }
    go(at.scope)
    return out
  }

  /** Keys set after the object was made: `patch.x = …`, `patch['x'] = …`. */
  function assigned(id: ts.Identifier): { key: string; value: ts.Expression; at: ts.Node }[] {
    return uses(id).flatMap(u => {
      const pa = u.parent
      const key = ts.isPropertyAccessExpression(pa) && pa.expression === u ? pa.name.text
        : ts.isElementAccessExpression(pa) && pa.expression === u && ts.isStringLiteralLike(pa.argumentExpression) ? pa.argumentExpression.text : null
      const as = pa.parent
      return key && ts.isBinaryExpression(as) && as.left === pa && as.operatorToken.kind === ts.SyntaxKind.EqualsToken ? [{ key, value: as.right, at: as }] : []
    })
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

  /** Numbers and true/false an expression can be, written as literals. */
  function plain(e: ts.Expression, deep = 0): (number | boolean)[] {
    e = unwrap(e)
    if (ts.isNumericLiteral(e)) return [Number(e.text)]
    if (ts.isPrefixUnaryExpression(e) && ts.isNumericLiteral(e.operand)) return [-Number(e.operand.text)]
    if (e.kind === ts.SyntaxKind.TrueKeyword) return [true]
    if (e.kind === ts.SyntaxKind.FalseKeyword) return [false]
    if (ts.isConditionalExpression(e)) return [...plain(e.whenTrue, deep), ...plain(e.whenFalse, deep)]
    if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) return [...plain(e.left, deep), ...plain(e.right, deep)]
    if (ts.isIdentifier(e) && deep < 3) { const r = resolve(e); return r ? plain(r, deep + 1) : [] }
    return []
  }

  function maybeNull(e: ts.Expression): boolean {
    e = unwrap(e)
    if (e.kind === ts.SyntaxKind.NullKeyword) return true
    if (ts.isConditionalExpression(e)) return maybeNull(e.whenTrue) || maybeNull(e.whenFalse)
    if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) return maybeNull(e.right)
    return false
  }

  /** A template keeps its fixed parts; what is filled in at run time becomes \u0000. */
  function wholeString(e: ts.Expression, deep = 0): string | null {
    e = unwrap(e)
    if (ts.isStringLiteralLike(e)) return e.text
    if (ts.isTemplateExpression(e)) return e.head.text + e.templateSpans.map(s => (wholeString(s.expression, deep + 1) ?? '\u0000') + s.literal.text).join('')
    if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === 'join' && deep < 3) {
      let arr = unwrap(e.expression.expression)
      if (ts.isIdentifier(arr)) arr = resolve(arr) ?? arr
      const parts = ts.isArrayLiteralExpression(arr) ? arr.elements.map(x => wholeString(x, deep + 1)) : null
      return parts?.every(x => x !== null) ? parts.join(e.arguments[0] ? wholeString(e.arguments[0], deep + 1) ?? ',' : ',') : null
    }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const a = wholeString(e.left, deep), b = wholeString(e.right, deep)
      return a !== null && b !== null ? a + b : null
    }
    if (ts.isIdentifier(e) && deep < 3) { const r = resolve(e); return r ? wholeString(r, deep + 1) : null }
    return null
  }

  const embeds = new Map<string, string>()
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
        embeds.set(head.includes(':') ? head.split(':')[0].trim() : rel, child)
        embeds.set(rel, child)
        checkSelect(n, child, m[2])
        continue
      }
      const col = (/^[\w]+:(?!:)/.test(raw) ? raw.slice(raw.indexOf(':') + 1) : raw).split('::')[0].split('->')[0].split('.')[0].trim()
      if (col === '*' || !/^\w+$/.test(col) || col === 'count') continue
      if (!t.c.includes(col)) add(n, table, 'select', col)
    }
  }

  function checkValue(n: ts.Node, table: string, op: string, col: string, e: ts.Expression) {
    const t = schema[table]
    const allowed = t?.ck?.[col]
    const bad = new Set<string>()
    for (const v of strings(e)) {
      if (allowed && !allowed.includes(v)) bad.add(`CHECK ${col}=${v}`)
      else if (v !== '' || op !== 'filter') { // `id ?? ''` in a filter is a type fix after a guard, and matches nothing
        const w = wrongType(t?.ty?.[col], v); if (w) bad.add(`TYPE ${col}='${v}' is not a ${w}`) }
    }
    for (const v of plain(e)) { const w = wrongType(t?.ty?.[col], v); if (w) bad.add(`TYPE ${col}=${v} is not a ${w}`) }
    if (op !== 'filter' && t?.nn?.includes(col) && maybeNull(e)) bad.add(`NULL into NOT NULL ${col}`)
    bad.forEach(b => add(n, table, op, b))
  }

  /** `a.eq.1,b.is.null,and(c.gt.2,d.is.null)` */
  function checkOr(n: ts.Node, table: string, expr: string) {
    for (const part of splitTop(expr)) {
      const g = part.match(/^(?:not\.)?(?:and|or)\(([\s\S]*)\)$/)
      if (g) { checkOr(n, table, g[1]); continue }
      const m = part.match(/^([\w>-]+)\.(?:not\.)?(\w+)\.([\s\S]*)$/)
      if (!m) continue
      const col = m[1].split('->')[0]
      if (!schema[table].c.includes(col)) add(n, table, 'or', col)
      else if (m[2] === 'eq' && !m[3].includes('\u0000') && !m[1].includes('->')) {
        const v = m[3].replace(/^"|"$/g, '')
        if (schema[table].ck?.[col] && !schema[table].ck![col].includes(v)) add(n, table, 'or', `CHECK ${col}=${v}`)
      }
    }
  }

  /** Object literals a payload can be; `open` when a spread or a computed key hides some keys. */
  function objects(e: ts.Expression, deep = 0): { o: ts.ObjectLiteralExpression; late?: ts.Identifier }[] {
    e = unwrap(e)
    if (ts.isObjectLiteralExpression(e)) return [{ o: e }]
    if (ts.isArrayLiteralExpression(e)) return e.elements.flatMap(x => (ts.isSpreadElement(x) ? objects(x.expression, deep) : objects(x, deep)))
    if (ts.isConditionalExpression(e)) return [...objects(e.whenTrue, deep), ...objects(e.whenFalse, deep)]
    if (ts.isBinaryExpression(e)) return [...objects(e.left, deep), ...objects(e.right, deep)]
    if (ts.isIdentifier(e) && deep < 4) {
      const id = e
      const r = resolve(id)
      const own = r ? objects(r, deep + 1) : []
      const pushed = uses(id).flatMap(u => {
        const pa = u.parent
        const call = pa.parent
        return ts.isPropertyAccessExpression(pa) && pa.expression === u && pa.name.text === 'push' && ts.isCallExpression(call) && call.expression === pa
          ? call.arguments.flatMap(a => objects(ts.isSpreadElement(a) ? a.expression : a, deep + 1)) : []
      })
      return [...own.map(x => (r && ts.isObjectLiteralExpression(r) ? { ...x, late: id } : x)), ...pushed]
    }
    if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)) {
      if (['map', 'flatMap'].includes(e.expression.name.text) && e.arguments[0]) {
        const fn = unwrap(e.arguments[0])
        if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) {
          if (!ts.isBlock(fn.body)) return objects(fn.body, deep)
          const res: { o: ts.ObjectLiteralExpression; late?: ts.Identifier }[] = []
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
    for (const { o, late } of objects(e)) {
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
      if (late) for (const a of assigned(late)) {
        keys.add(a.key)
        if (!t.c.includes(a.key)) add(a.at, table, op, a.key)
        else checkValue(a.at, table, op, a.key, a.value)
      }
      if (op !== 'update' && !open) for (const r of t.req) if (!keys.has(r)) add(n, table, op, `NOT NULL ${r} not given`)
    }
  }

  const visit = (n: ts.Node) => {
    ts.forEachChild(n, visit)
    if (!ts.isCallExpression(n)) return
    if (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'rpc') { checkRpc(n); return }
    if (!ts.isPropertyAccessExpression(n.expression) || n.expression.name.text !== 'from') { checkHelper(n); return }
    const arg = n.arguments[0]
    if (!arg) return
    const names = [...new Set(strings(arg))]
    const recv = n.expression.expression.getText(sf)
    if (/\bstorage$/.test(recv) || /^(Array|Buffer|Object|Uint8Array|Readable)$/.test(recv)) return
    for (const table of names) {
      if (!/^\w+$/.test(table)) continue
      if (!schema[table]) { add(n, table, 'from', 'TABLE missing'); continue }
      embeds.clear()
      chain(n, table)
    }
  }

  function checkRpc(n: ts.CallExpression) {
    const name = n.arguments[0] && wholeString(n.arguments[0])
    if (!name || !/^\w+$/.test(name)) return
    const sigs = (functions ??= loadFunctions())[name]
    if (!sigs) { add(n, name, 'rpc', 'FUNCTION missing'); return }
    const p = n.arguments[1] && unwrap(n.arguments[1])
    if (p && !ts.isObjectLiteralExpression(p)) return
    if (p && p.properties.some(x => !x.name || ts.isComputedPropertyName(x.name))) return
    const given = p ? p.properties.map(x => (x.name as ts.Identifier).text) : []
    if (!sigs.some(s => given.every(g => s.args.includes(g)) && given.length >= s.need)) add(n, name, 'rpc', `arguments (${given.join(', ')}) do not match (${sigs.map(s => s.args.join(', ')).join(' | ')})`)
  }

  /** helper('table', q => q.eq('col', …)) and upsertByKey(db, 'table', rows, …). */
  function checkHelper(n: ts.CallExpression) {
    const at = n.arguments.findIndex(a => ts.isStringLiteralLike(a) && !!schema[a.text])
    if (at < 0) return
    const table = (n.arguments[at] as ts.StringLiteral).text
    if (ts.isIdentifier(n.expression) && n.expression.text === 'upsertByKey' && n.arguments[at + 1]) checkPayload(n.arguments[at + 1], table, 'upsert', n.arguments[at + 1])
    for (const a of n.arguments.slice(at + 1)) {
      if (!ts.isArrowFunction(a) || a.parameters.length !== 1 || !ts.isIdentifier(a.parameters[0].name)) continue
      const q = a.parameters[0].name.text
      const go = (x: ts.Node) => {
        if (ts.isIdentifier(x) && x.text === q && ts.isPropertyAccessExpression(x.parent) && x.parent.expression === x) { embeds.clear(); chain(x, table) }
        ts.forEachChild(x, go)
      }
      go(a.body)
    }
  }

  function filterCall(call: ts.CallExpression, table: string, m: string) {
    const a = call.arguments
    const c = wholeString(a[0])
    if (!c) return
    const foreign = a.map(unwrap).filter(ts.isObjectLiteralExpression).flatMap(x => x.properties)
      .find(p => p.name && /^(foreignTable|referencedTable)$/.test((p.name as ts.Identifier).text))
    let on = table
    let col = c
    if (foreign) {
      const f = ts.isPropertyAssignment(foreign) ? wholeString(foreign.initializer) : null
      const child = f && (embeds.get(f) ?? (schema[f] ? f : null))
      if (!child) return
      on = child
    } else if (/^\w+\.\w+$/.test(c)) {
      const [f, k] = c.split('.')
      const child = embeds.get(f) ?? (schema[f] ? f : null)
      if (!child) { add(call, table, m, c); return }
      on = child
      col = k
    } else if (/^\w+\(\w+\)$/.test(c)) return
    if (/^\w+->/.test(col)) { if (!schema[on].c.includes(col.split('->')[0])) add(call, on, m, col); return }
    if (!/^\w+$/.test(col)) return
    if (!schema[on].c.includes(col)) { add(call, on, m, col); return }
    if (COMPARES.has(m) && a[1]) checkValue(call, on, 'filter', col, a[1])
    else if (m === 'in' && a[1]) {
      let l = unwrap(a[1])
      if (ts.isIdentifier(l)) l = resolve(l) ?? l
      if (ts.isArrayLiteralExpression(l)) l.elements.forEach(x => checkValue(call, on, 'filter', col, x))
    } else if (m === 'not' && a[1] && a[2] && wholeString(a[1]) === 'eq') checkValue(call, on, 'filter', col, a[2])
    else if (m === 'not' && a[1] && a[2] && wholeString(a[1]) === 'in') {
      const list = wholeString(a[2])
      const allowed = schema[on].ck?.[col]
      if (list && allowed && !list.includes('\u0000')) for (const v of list.replace(/^\(|\)$/g, '').split(',').map(x => x.trim().replace(/^"|"$/g, ''))) if (v && !allowed.includes(v)) add(call, on, 'filter', `CHECK ${col}=${v}`)
    }
  }

  const followed = new Set<ts.Node>()
  /** Walk outward from `x.from(…)` (or a variable that holds the query) through every call on it. */
  function chain(start: ts.Node, table: string) {
    let cur: ts.Node = start
    for (;;) {
      while (cur.parent && (ts.isAsExpression(cur.parent) || ts.isParenthesizedExpression(cur.parent) || ts.isNonNullExpression(cur.parent))) cur = cur.parent
      const pa = cur.parent
      if (!pa || !ts.isPropertyAccessExpression(pa) || pa.expression !== cur) break
      const call = pa.parent
      if (!call || !ts.isCallExpression(call) || call.expression !== pa) break
      const m = pa.name.text
      const a = call.arguments
      if (m === 'select' && a[0]) { const s = wholeString(a[0]); if (s !== null) checkSelect(call, table, s.replace(/\u0000/g, '*')) }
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
      } else if (m === 'or' && a[0]) {
        const s = wholeString(a[0])
        const f = a[1] && unwrap(a[1])
        const at = f && ts.isObjectLiteralExpression(f) && f.properties[0] && ts.isPropertyAssignment(f.properties[0]) ? wholeString(f.properties[0].initializer) : null
        const on = f ? (at && (embeds.get(at) ?? (schema[at] ? at : null))) : table
        if (s && on) checkOr(call, on, s)
      } else if (m === 'match' && a[0]) {
        const o = unwrap(a[0])
        if (ts.isObjectLiteralExpression(o)) for (const p of o.properties) if (p.name && !ts.isComputedPropertyName(p.name)) {
          const k = (p.name as ts.Identifier).text
          if (!schema[table].c.includes(k)) add(p, table, m, k)
          else if (ts.isPropertyAssignment(p)) checkValue(p, table, 'filter', k, p.initializer)
        }
      } else if (FILTERS.has(m) && a[0]) filterCall(call, table, m)
      cur = call
    }
    // `let q = db.from(…)…` then `q = q.eq(…)`: the rest of the query is wherever the variable is used.
    const holder = cur.parent
    const id = holder && ts.isVariableDeclaration(holder) && holder.initializer === cur && ts.isIdentifier(holder.name) ? holder.name
      : holder && ts.isBinaryExpression(holder) && holder.operatorToken.kind === ts.SyntaxKind.EqualsToken && holder.right === cur && ts.isIdentifier(holder.left) ? holder.left : null
    if (!id) return
    for (const u of uses(id)) {
      const pa = u.parent
      if (!ts.isPropertyAccessExpression(pa) || pa.expression !== u || !ts.isCallExpression(pa.parent) || pa.parent.expression !== pa) continue
      const key = u
      if (followed.has(key)) continue
      followed.add(key)
      chain(u, table)
    }
  }
  visit(sf)
  const seen = new Set<string>()
  return found.filter(f => { const k = `${f.line} ${f.table} ${f.op} ${f.problem}`; return seen.has(k) ? false : (seen.add(k), true) }).sort((x, y) => x.line - y.line)
}

export type ErrorFinding = { file: string; line: number; table: string; op: string; how: 'error not read' | 'never sent' }

/**
 * Calls whose { error } nobody looks at. supabase-js does not throw: a refused write comes back as a value, and a
 * query is only sent when it is awaited or .then()ed. A call that is returned, passed on or kept in a variable whose
 * use cannot be followed is given the benefit of the doubt.
 */
export function scanErrors(file: string, text: string): ErrorFinding[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: ErrorFinding[] = []
  const block = (n: ts.Node): ts.Node => { let p = n.parent; while (p && !ts.isBlock(p) && !ts.isSourceFile(p) && !ts.isCaseClause(p)) p = p.parent; return p }

  /** Does this binding (or a variable of this name) give up the error? */
  function reads(name: ts.BindingName, from: ts.Node): boolean {
    if (ts.isObjectBindingPattern(name)) return name.elements.some(e => e.dotDotDotToken || ((e.propertyName ?? e.name) as ts.Identifier).text === 'error')
    if (ts.isArrayBindingPattern(name)) return true
    const v = name.text
    let ok = false
    const go = (n: ts.Node) => {
      if (ok) return
      if (ts.isIdentifier(n) && n.text === v && n !== name) {
        const p = n.parent
        // `r.data` alone does not count; `r.error`, `r?.error`, `f(r)`, `return r`, `[...r]` do.
        if (!(ts.isPropertyAccessExpression(p) && p.expression === n && ['data', 'count', 'status'].includes(p.name.text))) ok = true
      }
      ts.forEachChild(n, go)
    }
    go(block(from))
    return ok
  }

  function judge(end: ts.Node, awaited: boolean): 'ok' | 'drop' | 'unsent' {
    const p = end.parent
    if (!p) return 'ok'
    if (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isNonNullExpression(p)) return judge(p, awaited)
    if (ts.isAwaitExpression(p)) return judge(p, true)
    if (ts.isVoidExpression(p)) return awaited ? 'drop' : 'unsent'
    if (ts.isExpressionStatement(p)) return awaited ? 'drop' : 'unsent'
    if (ts.isVariableDeclaration(p)) return ts.isIdentifier(p.name) && !awaited ? 'ok' : reads(p.name, p) ? 'ok' : 'drop'
    if (ts.isPropertyAccessExpression(p) && p.expression === end) {
      if (awaited) return p.name.text === 'error' ? 'ok' : 'drop'
      const call = p.parent
      if (ts.isCallExpression(call) && call.expression === p && p.name.text === 'then') {
        const cb = call.arguments[0] && unwrap(call.arguments[0])
        if (!cb) return 'drop'
        if (!ts.isArrowFunction(cb) && !ts.isFunctionExpression(cb)) return 'ok'
        if (!cb.parameters.length) return 'drop'
        const name = cb.parameters[0].name
        if (!ts.isIdentifier(name)) return reads(name, cb) ? 'ok' : 'drop'
        let ok = false
        const go = (n: ts.Node) => { if (ts.isIdentifier(n) && n.text === name.text && !(ts.isPropertyAccessExpression(n.parent) && ['data', 'count'].includes(n.parent.name.text))) ok = true; ts.forEachChild(n, go) }
        go(cb.body)
        return ok ? 'ok' : 'drop'
      }
      if (ts.isCallExpression(call) && call.expression === p && (p.name.text === 'catch' || p.name.text === 'finally')) return judge(call, awaited)
    }
    if (ts.isArrayLiteralExpression(p)) {
      const all = p.parent
      if (ts.isCallExpression(all) && /^Promise\.all(Settled)?$/.test(all.expression.getText(sf))) {
        const aw = all.parent
        if (ts.isAwaitExpression(aw)) {
          let up: ts.Node = aw
          while (ts.isAsExpression(up.parent) || ts.isParenthesizedExpression(up.parent)) up = up.parent
          if (ts.isExpressionStatement(up.parent)) return 'drop'
          if (ts.isVariableDeclaration(up.parent) && ts.isArrayBindingPattern(up.parent.name)) {
            const el = up.parent.name.elements[p.elements.indexOf(end as ts.Expression)]
            if (el && ts.isBindingElement(el)) return reads(el.name, up.parent) ? 'ok' : 'drop'
            return el ? 'drop' : 'ok'
          }
        }
      }
    }
    return 'ok'
  }

  const visit = (n: ts.Node) => {
    ts.forEachChild(n, visit)
    if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return
    const kind = n.expression.name.text
    if (kind !== 'from' && kind !== 'rpc') return
    const recv = n.expression.expression.getText(sf)
    if (/\bstorage$/.test(recv) || /^(Array|Buffer|Object|Uint8Array|Readable)$/.test(recv) || !n.arguments[0]) return
    let cur: ts.Node = n
    let op = kind === 'rpc' ? 'rpc' : ''
    let safe = false
    for (;;) {
      while (ts.isAsExpression(cur.parent) || ts.isParenthesizedExpression(cur.parent) || ts.isNonNullExpression(cur.parent)) cur = cur.parent
      const pa = cur.parent
      if (!ts.isPropertyAccessExpression(pa) || pa.expression !== cur || !ts.isCallExpression(pa.parent) || pa.parent.expression !== pa) break
      const m = pa.name.text
      if (m === 'then' || m === 'catch' || m === 'finally') break
      if (['insert', 'update', 'upsert', 'delete'].includes(m)) op = m
      else if (m === 'select' && !op) op = 'select'
      if (m === 'throwOnError') safe = true
      cur = pa.parent
    }
    if (!op || safe) return
    const j = judge(cur, false)
    if (j === 'ok') return
    const a = unwrap(n.arguments[0])
    out.push({ file, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, table: ts.isStringLiteralLike(a) ? a.text : a.getText(sf), op, how: j === 'unsent' ? 'never sent' : 'error not read' })
  }
  visit(sf)
  return out.sort((x, y) => x.line - y.line)
}

/** Tables that gain rows with every day of trading. A read of one can pass 1,000 rows, where the API stops and says nothing. */
export const GROWING = new Set(['pos_sales', 'pos_sale_items', 'pos_sale_payments', 'pos_split_payments', 'pos_sale_returns', 'pos_customers', 'customers', 'pos_products', 'pos_outlet_inventory',
  'stock_movements', 'pos_stock_adjustments', 'pos_product_batches', 'pos_timesheets', 'staff_shifts', 'pos_loyalty_transactions', 'loyalty_preload_ledger', 'gift_card_transactions', 'pos_waste_log', 'waste_log',
  'bookings', 'pos_online_orders', 'invoices', 'invoice_line_items', 'supplier_invoices', 'supplier_invoice_items', 'pos_purchase_orders', 'pos_purchase_order_items', 'business_expenses', 'bank_transactions',
  'activity_log', 'aria_ai_calls', 'cost_events', 'google_reviews', 'customer_clv_scores', 'product_velocity', 'product_performance_scores', 'campaign_recipients', 'aria_autopilot_actions'])
/** One of these in the filter keeps a read to one thing's own rows. */
const ONE_THING = /^(id|sale_id|order_id|invoice_id|transfer_id|original_sale_id|customer_id|recipe_id|campaign_id|session_id|cash_session_id|gift_card_id|batch_id|receipt_token|sale_number|order_number|barcode|sku|phone|email|group_id|split_id|conversation_id|stripe_payment_intent_id|payment_intent_id|loyalty_identity_id)$/
export type UnpagedFinding = { file: string; line: number; table: string; limit: number | null }

/**
 * Reads of a growing table that can be cut short without a word: no page (.range, readAll, or resuming after the last id),
 * not a count only, not one row, not one thing's own rows. A `.limit()` under 200 is a list for a screen, unless `sums` finds
 * the rows being added up.
 */
export function scanUnpaged(file: string, text: string): UnpagedFinding[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: UnpagedFinding[] = []
  const visit = (n: ts.Node) => {
    ts.forEachChild(n, visit)
    if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression) || n.expression.name.text !== 'from') return
    const a = n.arguments[0]
    if (!a || !ts.isStringLiteralLike(a) || !GROWING.has(a.text)) return
    const calls: { m: string; args: ts.NodeArray<ts.Expression> }[] = []
    const follow = (start: ts.Node): ts.Node => {
      let cur = start
      for (;;) {
        while (ts.isAsExpression(cur.parent) || ts.isParenthesizedExpression(cur.parent) || ts.isNonNullExpression(cur.parent)) cur = cur.parent
        const pa = cur.parent
        if (!ts.isPropertyAccessExpression(pa) || pa.expression !== cur || !ts.isCallExpression(pa.parent) || pa.parent.expression !== pa) return cur
        calls.push({ m: pa.name.text, args: pa.parent.arguments })
        cur = pa.parent
      }
    }
    const end = follow(n)
    /** `allRows(…)`, `allRowsFor(ids, some => …)`: the pages are read there. */
    const paged = (x: ts.Node): boolean => {
      const p = ts.isArrowFunction(x.parent) && x.parent.body === x ? x.parent.parent : x.parent
      if (ts.isCallExpression(p) && /^allRows(For)?$/.test(p.expression.getText(sf))) return true
      // allRowsFor(ids, some => { const q = …; return q })
      for (let up: ts.Node = x; up.parent; up = up.parent) {
        if (ts.isArrowFunction(up)) return ts.isCallExpression(up.parent) && up.parent.expression.getText(sf) === 'allRowsFor'
      }
      return false
    }
    if (paged(end)) return
    let later = false
    // `let q = db.from(…)` then `q = q.range(…)` in the same function.
    const v = end.parent
    if (ts.isVariableDeclaration(v) && ts.isIdentifier(v.name) && v.initializer === end) {
      const name = v.name.text
      let fn: ts.Node = v
      while (fn.parent && !ts.isFunctionLike(fn)) fn = fn.parent
      const go = (x: ts.Node) => {
        if (ts.isIdentifier(x) && x.text === name && x !== v.name && ts.isPropertyAccessExpression(x.parent) && x.parent.expression === x) { if (paged(follow(x))) later = true }
        if (ts.isIdentifier(x) && x.text === name && x !== v.name && paged(x)) later = true
        ts.forEachChild(x, go)
      }
      go(fn)
    }
    if (later) return
    const has = (m: string) => calls.find(c => c.m === m)
    if (['insert', 'update', 'upsert', 'delete', 'range', 'single', 'maybeSingle'].some(has)) return
    const sel = has('select')
    if (!sel || (sel.args[1] && /head:\s*true/.test(sel.args[1].getText(sf)))) return
    if (calls.some(c => c.m === 'eq' && c.args[0] && ts.isStringLiteralLike(c.args[0]) && ONE_THING.test(c.args[0].text))) return
    if (calls.some(c => c.m === 'gt' && c.args[0] && ts.isStringLiteralLike(c.args[0]) && c.args[0].text === 'id')) return // resumes after the last id
    const lim = has('limit')?.args[0]
    const limit = lim ? (ts.isNumericLiteral(lim) ? Number(lim.text.replace(/_/g, '')) : null) : null
    if (lim && limit !== null && limit < 200) return
    if (lim && limit === null && !/^[A-Z_]+$/.test(lim.getText(sf))) return // a page size asked for by the caller
    out.push({ file, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, table: a.text, limit })
  }
  visit(sf)
  return out.sort((x, y) => x.line - y.line)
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
  const args = process.argv.slice(2)
  const roots = args.filter(a => !a.startsWith('--')).length ? args.filter(a => !a.startsWith('--')) : ['src']
  // exitCode, never process.exit(): that cuts a long list short when the output is piped.
  if (args.includes('--unpaged')) {
    const all = roots.flatMap(filesUnder).flatMap(f => scanUnpaged(f, fs.readFileSync(f, 'utf8')))
    for (const f of all) console.log(`${f.file}:${f.line} ${f.table} ${f.limit ?? 'no limit'}`)
    console.log(`${all.length} reads`)
    process.exitCode = all.length ? 1 : 0
  } else if (args.includes('--errors')) {
    const all = roots.flatMap(filesUnder).flatMap(f => scanErrors(f, fs.readFileSync(f, 'utf8')))
    for (const f of all) console.log(`${f.file}:${f.line} ${f.table} ${f.op} ${f.how}`)
    console.log(`${all.length} calls`)
    process.exitCode = all.length ? 1 : 0
  } else {
    const schema = loadSchema()
    const all = roots.flatMap(filesUnder).flatMap(f => scanSource(f, fs.readFileSync(f, 'utf8'), schema))
    for (const f of all) console.log(`${f.file}:${f.line} ${f.table} ${f.op} ${f.problem}`)
    console.log(`${all.length} mismatches`)
    process.exitCode = all.length ? 1 : 0
  }
}
