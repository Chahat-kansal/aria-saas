// M23 phase 2 — no new raw fetch() in the owner's screens. A read goes through useRead / useReader (one answer shared, read
// again after a save, never another business's, a failure shown). A save goes through saveFetch (sent once, a refusal
// shown, every open screen told). The files that still call fetch are listed with how many times; that list only shrinks.
// MUTATION CHECK: add `fetch('/api/x')` to any component and "no file calls fetch more than its number" goes red.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { isClientFile, rawFetches } from './raw-fetch-rule'
import list from './raw-fetch-grandfather.json'

// Lower both with each batch (npx tsx scripts/raw-fetch-list.ts prints them). Never raise them.
const FILES = 513
const CALLS = 1674

const ROOT = path.resolve(__dirname, '../../..')
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const files = walk(path.join(ROOT, 'src')).map(f => path.relative(ROOT, f).split(path.sep).join('/')).filter(f => /\.tsx?$/.test(f))
const now: Record<string, number> = {}
let scanned = 0
for (const f of files) { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); if (!isClientFile(f, t)) continue; scanned++; const n = rawFetches(f, t); if (n) now[f] = n }
const allowed = list as Record<string, number>

describe('what counts', () => {
  const n = (t: string) => rawFetches('a.tsx', t)
  it('sees fetch however it is reached', () => {
    expect(n("fetch('/api/x'); void window.fetch('/api/y'); const f = fetch; load(fetch)")).toBe(4)
    expect(n('const a = <button onClick={() => fetch(`/api/${id}`)} />')).toBe(1)
  })
  it('does not see the helpers, a comment, a string or a type', () => {
    expect(n("saveFetch('/a'); apiFetch('/b'); c.fetchQuery(); kit.fetch('/x'); // fetch('/c')\nconst s = \"fetch('/d')\"; let g: typeof fetch; const o = { fetch: 1 }")).toBe(0)
  })
  it('replacing it, comparing it and naming its type are not calls; keeping it to call later is one', () => {
    expect(n('const real = window.fetch; const held: typeof window.fetch = async (a, b) => real(a, b); window.fetch = held; if (window.fetch === held) window.fetch = real')).toBe(1)
  })
  it('knows a browser file', () => {
    expect(isClientFile('src/app/dashboard/x/page.tsx', "// note\n'use client'\n")).toBe(true)
    expect(isClientFile('src/components/X.tsx', 'export const X = 1')).toBe(true)
    expect(isClientFile('src/app/dashboard/x/page.tsx', "export const s = 'use client'")).toBe(false)
    expect(isClientFile('src/app/api/x/route.ts', 'export const GET = 1')).toBe(false)
  })
})

describe('no new raw fetch in the owner\'s screens', () => {
  it('read the real screens', () => { expect(scanned).toBeGreaterThan(900) })
  it('no file calls fetch more than its number', () => {
    const over = Object.entries(now).filter(([f, n]) => n > (allowed[f] ?? 0)).map(([f, n]) => `${f}: ${n}, allowed ${allowed[f] ?? 0}`)
    expect(over, 'read with useRead (src/lib/query/use-read.ts), save with saveFetch (src/lib/api/save-fetch.ts)').toEqual([])
  })
  it('no file that is finished is still listed', () => {
    expect(Object.keys(allowed).filter(f => !now[f]), 'run npx tsx scripts/raw-fetch-list.ts').toEqual([])
  })
  it('the list has not grown', () => {
    expect(Object.keys(allowed).length).toBeLessThanOrEqual(FILES)
    expect(Object.values(allowed).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(CALLS)
  })
})
