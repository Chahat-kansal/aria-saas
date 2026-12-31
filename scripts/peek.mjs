#!/usr/bin/env node
// Read part of a big file instead of all of it. Read-only.
//   node scripts/peek.mjs outline <file>         symbols with line ranges
//   node scripts/peek.mjs symbol  <file> <name>  one symbol's source, with line numbers
//   node scripts/peek.mjs table   <name>         one table (or view) from database.types.ts
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const [cmd, a, b] = process.argv.slice(2)
const fail = (m) => { console.error(m); process.exit(1) }
const load = (f) => {
  let text
  try { text = readFileSync(f, 'utf8') } catch { fail(`cannot read ${f}`) }
  return ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, /x$/.test(f) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
}
const range = (s, n) => [
  s.getLineAndCharacterOfPosition(n.getStart(s)).line + 1,
  s.getLineAndCharacterOfPosition(n.end).line + 1,
]
const print = (s, n) => {
  const [from, to] = range(s, n)
  s.text.split(/\r?\n/).slice(from - 1, to).forEach((l, i) => console.log(`${from + i}\t${l}`))
}

// Functions, components, classes, types and constants, including those nested inside a component.
function symbols(s) {
  const out = []
  const visit = (n, depth) => {
    let name
    let next = depth
    const named = ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n) || ts.isMethodDeclaration(n) ||
      ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isEnumDeclaration(n)
    if (named) name = n.name?.getText(s) ?? 'default'
    else if (ts.isVariableDeclaration(n)) name = n.name.getText(s).replace(/\s+/g, ' ')
    if (name) { out.push({ name, node: ts.isVariableDeclaration(n) ? n.parent.parent : n, depth }); next++ }
    ts.forEachChild(n, (c) => visit(c, next))
  }
  visit(s, 0)
  return out
}

if (cmd === 'outline' && a) {
  const s = load(a)
  console.log(`${a}: ${s.getLineAndCharacterOfPosition(s.end).line + 1} lines`)
  for (const { name, node, depth } of symbols(s)) {
    const [from, to] = range(s, node)
    // Top level: everything. Nested: only blocks worth jumping to.
    if (depth === 0 || (depth === 1 && to - from >= 4)) console.log(`${'  '.repeat(depth)}${from}-${to} ${name.slice(0, 80)}`)
  }
} else if (cmd === 'symbol' && a && b) {
  const s = load(a)
  const hits = symbols(s).filter((x) => x.name === b || x.name.split(/[^\w$]+/).includes(b))
  if (!hits.length) fail(`no symbol "${b}" in ${a}`)
  const exact = hits.filter((x) => x.name === b)
  const show = exact.length ? exact : hits
  if (show.length > 1) console.log(`${show.length} matches: ${show.map((x) => range(s, x.node).join('-')).join(', ')}. Showing the first.`)
  print(s, show[0].node)
} else if (cmd === 'table' && a) {
  const s = load('src/types/database.types.ts')
  let found
  const visit = (n, path) => {
    if (found) return
    if (ts.isPropertySignature(n)) {
      const key = n.name.getText(s).replace(/['"]/g, '')
      if (key === a && ['Tables', 'Views'].includes(path.at(-1))) { found = n; return }
      path = [...path, key]
    }
    ts.forEachChild(n, (c) => visit(c, path))
  }
  visit(s, [])
  if (!found) fail(`no table or view "${a}" in database.types.ts (it can lag production: check the live database)`)
  // Insert and Update repeat Row's columns, so print Row and Relationships only.
  for (const m of found.type.members) if (['Row', 'Relationships'].includes(m.name.getText(s))) print(s, m)
} else {
  fail('usage: node scripts/peek.mjs outline <file> | symbol <file> <name> | table <name>')
}
