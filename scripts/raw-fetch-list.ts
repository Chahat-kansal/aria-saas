// M23 — lower the list of browser files that still call fetch themselves:  npx tsx scripts/raw-fetch-list.ts
// It only ever lowers a number or takes a file out. A file that is not listed, or has more than its number, is left for
// the test (src/lib/query/raw-fetch-rule.test.ts) to refuse. `--start` wrote the first list, once.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isClientFile, rawFetches } from '../src/lib/query/raw-fetch-rule'

const LIST = 'src/lib/query/raw-fetch-grandfather.json'
const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p.split('\\').join('/')] })
const now: Record<string, number> = {}
for (const f of walk('src')) { if (!/\.tsx?$/.test(f)) continue; const t = readFileSync(f, 'utf8'); if (isClientFile(f, t)) { const n = rawFetches(f, t); if (n) now[f] = n } }
const was: Record<string, number> | null = process.argv.includes('--start') ? null : JSON.parse(readFileSync(LIST, 'utf8'))
const next = was ? Object.fromEntries(Object.entries(was).filter(([f]) => now[f]).map(([f, n]) => [f, Math.min(n, now[f])])) : now
writeFileSync(LIST, JSON.stringify(Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b, 'en'))), null, 0).replace(/,"/g, ',\n"').replace('{', '{\n').replace(/}$/, '\n}\n'))
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0)
console.log(`${Object.keys(next).length} files, ${sum(next)} calls` + (was ? ` (was ${Object.keys(was).length} files, ${sum(was)} calls)` : ''))
