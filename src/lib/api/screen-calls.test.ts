// PHONE-PASS P3 — a button that calls an address which does not exist looks fine, compiles, and does nothing. Twelve did.
// This reads every fetch in a screen and checks that the route file is there and answers that method.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(__dirname, '..', '..'), API = join(SRC, 'app', 'api')
const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p] })
const rel = (p: string) => relative(SRC, p).split('\\').join('/')

const routes = walk(API).filter(p => /route\.tsx?$/.test(p)).map(p => {
  const at = '/api' + p.slice(API.length).split('\\').join('/').replace(/\/route\.tsx?$/, ''), text = readFileSync(p, 'utf8')
  const re = new RegExp('^' + at.split('/').map(s => /^\[\.\.\./.test(s) ? '.+' : /^\[/.test(s) ? '[^/]+' : s.replace(/[.*+?^${}()|\\]/g, '\\$&')).join('/') + '$')
  const methods = new Set([...text.matchAll(/export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g)].map(m => m[1]))
  const segs = at.split('/')
  // A part the screen fills in ('X') may land on a folder with a fixed name: /api/integrations/${platform}/sync.
  const fits = (url: string) => { const u = url.split('/'); return u.length === segs.length && u.every((x, i) => x === 'X' || x === segs[i] || /^\[/.test(segs[i])) }
  return { re, fits, methods, unknown: /export \{[^}]*(GET|POST|PATCH|DELETE)/.test(text) || !methods.size }
})

// Known and listed for a decision in docs/aria/RUN-PHONE-PASS.md. Take a line out when it is fixed; never add one.
const KNOWN = [
  'app/dashboard/customer-tabs/page.tsx PATCH /api/pos/customers/X/balance', // money: how a tab payment is recorded
  'app/dashboard/customer-tabs/page.tsx POST /api/pos/customers/X/statement', // emails a customer about a debt
  'app/pos/customers/page.tsx DELETE /api/pos/customers',
  'app/pos/price-sets/page.tsx DELETE /api/pos/price-sets', // already switched off in the page (PRICE_SETS_WRITABLE)
  'app/pos/setup/welcome/page.tsx POST /api/pos/setup',
  'app/staff/payslip/[run_id]/page.tsx GET /api/businesses/X', // the payslip prints without the business name
]

export function callsIn(text: string): Array<{ method: string; url: string }> {
  const out: Array<{ method: string; url: string }> = []
  for (const m of text.matchAll(/\b(?:fetch|saveFetch|apiFetch|loadJson|useRead|runRead|read)(?:<[^\n]*?>)?\(\s*(?:\w+ && |[^'`()\n]{0,60}\? )?((?:'[^'\n]*'|`[^`\n]*`)(?:\s*\+\s*(?:'[^'\n]*'|`[^`]*`|[\w.?!()[\]]+))*)/g)) {
    let url = ''
    for (const p of m[1].matchAll(/'([^'\n]*)'|`([^`\n]*)`|\+\s*([\w.?!()[\]]+)/g)) url += p[1] ?? (p[2] !== undefined ? p[2].replace(/\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, 'X') : 'X')
    if (!url.startsWith('/api/')) continue
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 170).split(/fetch\(/i)[0]
    // M23 — a read through the one cache (useRead, read) is a GET unless it carries a body, which makes it a POST.
    const viaCache = /^(useRead|runRead|read)\b/.test(m[0])
    out.push({ method: viaCache ? (/^[^)\n]{0,40}\{ ?body[:,]/.test(after) ? 'POST' : 'GET') : /^\s*,?[\s\S]{0,140}?method: *['"](\w+)/.exec(after)?.[1] ?? 'GET', url: url.split('?')[0].replace(/\/$/, '').replace(/X+/g, 'X') })
  }
  return out
}

describe('every address a screen calls', () => {
  it('exists, and answers that method', () => {
    const off: string[] = []
    // Warehouse is parked; the stock app builds its addresses from parts this reader cannot follow.
    for (const p of walk(SRC).filter(p => /\.tsx$/.test(p) && !/\.test\.|warehouse|app[\\/]inventory|app[\\/]admin/.test(p))) {
      for (const c of callsIn(readFileSync(p, 'utf8'))) {
        const hit = routes.filter(r => r.re.test(c.url) || r.fits(c.url) || (c.url.endsWith('X') && r.re.test(c.url.slice(0, -1))))
        if (!hit.length || !hit.some(r => r.unknown || r.methods.has(c.method))) off.push(`${rel(p)} ${c.method} ${c.url}`)
      }
    }
    expect([...new Set(off)].filter(o => !KNOWN.includes(o)).sort()).toEqual([])
  })
  it('the reader sees a path built from parts and its method', () => {
    expect(callsIn("await saveFetch('/api/a/' + id + '/b', { method: 'PATCH', body })")).toEqual([{ method: 'PATCH', url: '/api/a/X/b' }])
    expect(callsIn('fetch(`/api/a/${x}?q=${y}`)')).toEqual([{ method: 'GET', url: '/api/a/X' }])
    expect(callsIn("useRead<{ a?: Array<{ b: string }> }>(id ? '/api/a' : null, { what: 'x' })")).toEqual([{ method: 'GET', url: '/api/a' }])
    expect(callsIn("await read<D>('/api/a/c', { body: { x }, quiet: true })")).toEqual([{ method: 'POST', url: '/api/a/c' }])
  })
})
