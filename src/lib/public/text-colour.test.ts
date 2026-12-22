// EXTERNAL-1 — the site's default text is near-white (the dashboard is dark). A white public page that does not
// set its own colour shows customers a blank: the invoice hid the venue, every line and the total; the kiosk hid
// every item name. So each page-sized box that is not dark must name a text colour on the same element.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
const dirs = ['invoice', 'quote', 'receipt', 'share', 'store', 'book', 'menu', 'kiosk', 'kiosk-tablet', 'in-store', 'loyalty', 'print', 'inventory', '[slug]']
const files = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [] })
export const bare = (src: string) => [...src.matchAll(/style=\{\{([^}]*min[hH]eight: ?'100d?vh'[^}]*)\}\}/g)].map(m => m[1])
  .filter(s => /background/.test(s) && !/background: ?'#(0|1)/.test(s) && !/(^|[\s,])color:/.test(s))
it('every light public page names its text colour', () => {
  const found = dirs.flatMap(d => files(join('src/app', d))).flatMap(f => bare(readFileSync(f, 'utf8')).map(s => f + ': ' + s.trim().slice(0, 90)))
  expect(found).toEqual([])
})
