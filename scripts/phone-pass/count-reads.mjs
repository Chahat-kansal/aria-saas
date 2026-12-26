// SPEED-2 — how many database reads does opening a page start, and which requests start them?
//   ANTHROPIC_API_KEY=stub must be set for start.sh, or the remarks stop before they read.   node scripts/phone-pass/count-reads.mjs --out <dir> [--pages /dashboard,/dashboard/staff/roster]
import { p, FAKE, BASE } from './till-browser.mjs'
const i = process.argv.indexOf('--pages'), pages = i > 0 ? process.argv[i + 1].split(',') : ['/dashboard', '/dashboard/staff/roster']
const take = async () => (await fetch(FAKE + '/__reads')).json()
const count = a => { const n = {}; for (const x of a) n[x] = (n[x] ?? 0) + 1; return Object.entries(n).sort((x, y) => y[1] - x[1]) }
let api = []; p.on('request', r => { const u = new URL(r.url()); if (u.origin === BASE && u.pathname.startsWith('/api/')) api.push(r.method() + ' ' + u.pathname) })
for (const url of pages) {
  await p.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.waitForTimeout(25000)
  await p.evaluate(() => sessionStorage.clear()); await take(); api = []
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(16000)
  const r = await take()
  console.log(`${url}: ${r.length} reads from ${api.length} requests`)
  console.log('  tables ', count(r.map(x => x.split('?')[0])).slice(0, 10).map(x => x.join(' ')).join(', '))
  console.log('  same read', count(r).slice(0, 14).map(x => `${x[1]}x ${x[0]}`).join(' | '))
  console.log('  requests', count(api).map(x => (x[1] > 1 ? x[1] + 'x ' : '') + x[0].replace('/api/', '')).join(', '))
}
process.exit(0)
