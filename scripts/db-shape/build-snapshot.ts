/**
 * Rebuilds schema.json and functions.json from the live database (COLUMN-TRUTH).
 *
 *   1. run scripts/db-shape/snapshot.sql read-only against production and save the JSON it returns
 *   2. npx tsx scripts/db-shape/build-snapshot.ts <that file> <YYYY-MM-DD read>
 *
 * Never edit the two JSON files by hand: they exist to say what production is, not what we want.
 * Per table: c columns · req NOT NULL with no default · nn every NOT NULL · gen generated · ty type family
 * (only where a literal can be wrong) · ck values a CHECK allows · fk links · uq unique indexes.
 */
import fs from 'node:fs'
import path from 'node:path'

type Raw = {
  cols: Record<string, [string, string, number, number, string][]>
  checks: [string, string, string][]
  fks: [string, string, string, string][]
  uniq: [string, string, string][]
  fns: [string, string[], number, number, string[] | null][]
}

const bare = (s: string) => s.replace(/"/g, '')

/** i integer · n number · u uuid · b boolean · t date or time. Text, json and arrays take any literal. */
export function family(type: string): string | null {
  if (type.endsWith('[]')) return null
  if (/^(integer|bigint|smallint)/.test(type)) return 'i'
  if (/^(numeric|double precision|real)/.test(type)) return 'n'
  if (type === 'uuid') return 'u'
  if (type === 'boolean') return 'b'
  if (/^(timestamp|date|time)/.test(type)) return 't'
  return null
}

/** `col = ANY (ARRAY['a'::text, …])` or `col = 'a'`, alone or with `col IS NULL OR`. Anything else is not a value list. */
export function allowedValues(def: string): [string, string[]] | null {
  const s = def.replace(/::[a-z_]+( varying)?(\(\d+\))?(\[\])?/g, '').replace(/ NOT VALID$/, '')
  const list = s.match(/^CHECK \(\(+(?:\(?(\w+)\)? IS NULL\) OR \()?\(?(\w+)\)? = ANY \(\(?ARRAY\[([^\]]*)\]\)?\)\)*(?: OR \((\w+) IS NULL\)\)*)?$/)
  const one = s.match(/^CHECK \(\(+(?:(\w+) IS NULL\) OR \()?(\w+) = ('(?:[^']|'')*')\)+$/)
  const m = list ?? one
  if (!m || (m[1] && m[1] !== m[2]) || (list?.[4] && list[4] !== m[2])) return null
  const vals = [...m[3].matchAll(/'((?:[^']|'')*)'/g)].map(x => x[1].replace(/''/g, "'"))
  return vals.length ? [m[2], vals] : null
}

export function build(raw: Raw) {
  const out: Record<string, Record<string, unknown>> = {}
  for (const t of Object.keys(raw.cols).sort()) {
    const cols = raw.cols[t]
    const ty: Record<string, string> = {}
    for (const [c, type] of cols) { const f = family(type); if (f) ty[c] = f }
    const gen = cols.filter(c => c[4]).map(c => c[0])
    const nn = cols.filter(c => c[2]).map(c => c[0])
    const e: Record<string, unknown> = { c: cols.map(c => c[0]), req: cols.filter(c => c[2] && !c[3] && !c[4]).map(c => c[0]), nn, ty }
    if (gen.length) e.gen = gen
    const ck: Record<string, string[]> = {}
    for (const [tb, , def] of raw.checks) {
      if (bare(tb) !== t) continue
      const a = allowedValues(def)
      if (a) ck[a[0]] = ck[a[0]] ? ck[a[0]].filter(v => a[1].includes(v)) : a[1]
    }
    if (Object.keys(ck).length) e.ck = ck
    const fk: Record<string, [string, string][]> = {}
    for (const [tb, name, to, def] of raw.fks) {
      const col = bare(tb) === t && def.match(/FOREIGN KEY \(([^)]*)\)/)
      if (col) (fk[bare(to)] ??= []).push([bare(col[1]), name])
    }
    if (Object.keys(fk).length) e.fk = fk
    const uq = raw.uniq.filter(u => u[0] === t).map(u => u[2].replace(/^.*? USING \w+ /, ''))
    if (uq.length) e.uq = uq
    out[t] = e
  }
  const fns: Record<string, { args: string[]; need: number }[]> = {}
  for (const [name, args, n, defaults, modes] of raw.fns) {
    const inputs = args.filter((_, i) => !modes || ['i', 'b', 'v'].includes(modes[i]))
    ;(fns[name] ??= []).push({ args: inputs.slice(0, n), need: n - defaults })
  }
  return { schema: out, functions: Object.fromEntries(Object.entries(fns).sort(([a], [b]) => a.localeCompare(b))) }
}

if (process.argv[1] && /build-snapshot\.ts$/.test(process.argv[1])) {
  const [file, date] = process.argv.slice(2)
  if (!file || !/^\d{4}-\d\d-\d\d$/.test(date ?? '')) throw new Error('usage: build-snapshot.ts <raw.json> <YYYY-MM-DD>')
  const { schema, functions } = build(JSON.parse(fs.readFileSync(file, 'utf8')) as Raw)
  const line = (o: Record<string, unknown>) => '{\n' + Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n') + '\n}\n'
  fs.writeFileSync(path.join(__dirname, 'schema.json'), line(schema))
  fs.writeFileSync(path.join(__dirname, 'functions.json'), line({ _read: date, ...functions }))
  console.log(`${Object.keys(schema).length} tables and views, ${Object.keys(functions).length} functions`)
}
