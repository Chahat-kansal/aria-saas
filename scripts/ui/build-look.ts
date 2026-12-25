// NEW LOOK — writes src/styles/look-next.generated.css: colours typed into class names (bg-[#13131a]) that a dashboard page can reach.
// Colours typed into style={{…}} are handled while the page runs, by src/lib/ui/look-paint.ts. Both use the same rules.
//   npx tsx scripts/ui/build-look.ts
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FILLS, isFill, parseColour, recolour } from '../../src/lib/ui/look-paint'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const OUT = join(ROOT, 'src/styles/look-next.generated.css')
const SKIP = /components\/(terminal|landing|marketing|cx|community|visa|venue|inventory-app|public)\/|\.test\.|\/next\//

/** Every dashboard page, then every import, followed to the end. */
function source() {
  const files = new Set<string>(), isFile = (p: string) => { try { return statSync(p).isFile() } catch { return false } }
  const find = (p: string) => ['', '.tsx', '.ts', '/index.tsx', '/index.ts'].map(e => p + e).find(isFile)
  const reach = (f?: string) => { if (!f || files.has(f) || !/\.tsx?$/.test(f) || SKIP.test(f)) return; files.add(f); for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([@.][^'"]+)['"]/g)) reach(find(m[1].startsWith('@/') ? join(ROOT, 'src', m[1].slice(2)) : join(dirname(f), m[1]))) }
  const go = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) go(p); else reach(p) } }
  go(join(ROOT, 'src/app/dashboard')); go(join(ROOT, 'src/app/pos')); return [...files].map(f => readFileSync(f, 'utf8')).join('\n')
}
const esc = (c: string) => c.replace(/[^\w-]/g, m => '\\' + m), PRESS = ':is(button,a,[role=button],label,summary):not([role=switch],:has(> :is(span,div,i):empty:only-child))'

export function build() {
  const base = new Map<string, string[]>(), late = new Map<string, string[]>(), put = (m: Map<string, string[]>, d: string, s: string) => m.set(d, [...(m.get(d) ?? []), s])
  for (const cls of [...new Set(source().match(/(?:[a-z-]+:)*(?:bg|text|border(?:-[lrtb])?|from|via|to)-\[(?:#[0-9a-fA-F]{3,8}|rgba?\([\d.,]+\))\](?:\/\d+)?/g) ?? [])].sort()) {
    const m = cls.match(/^((?:[a-z-]+:)*)([a-z-]+?)-\[([^\]]+)\](?:\/(\d+))?$/), c = m && parseColour(m[3]); if (!m || !c || /^(from|via|to)$/.test(m[2])) continue
    if (m[4]) c[3] = Number(m[4]) / 100
    let sel = '.' + esc(cls), ok = true
    for (const v of m[1].split(':').filter(Boolean)) { if (/^(hover|focus|focus-visible|active|disabled)$/.test(v)) sel += ':' + v; else if (v === 'group-hover') sel = '.group:hover ' + sel; else ok = false }
    const kind = m[2] === 'bg' ? 'bg' : m[2] === 'text' ? 'text' : 'line', v = ok ? recolour(c, kind) : null; if (!v) continue
    if (!isFill(v)) { put(base, `${{ text: 'color', bg: 'background-color', line: 'border-color' }[kind]}:${v}!important`, sel); continue }
    const [bg, ink] = FILLS[v]
    if (v === 'WHITE' || v === 'PAPER') { put(late, `background:${bg}!important`, `${sel}:not(.rounded-full,:has(> img,> svg,> canvas),button,a)`); put(late, 'background:var(--nx-raise)!important;color:var(--nx-ink)!important', `${sel}:is(button,a)`); continue }
    put(late, `background:${bg}!important;color:${ink}!important`, sel); put(late, 'color:inherit!important', `${sel} *`); if (v === 'ACCENT') put(late, 'background:var(--nx-on)!important;color:var(--nx-on-ink)!important', sel + PRESS)
  }
  const css = (m: Map<string, string[]>) => [...m].map(([d, s]) => `html[data-look="next"] :is(${s.join(',')}):where(:not([data-own],[data-own] *)){${d}}`).join('\n')
  return `/* Written by scripts/ui/build-look.ts. Do not edit: run it again. */\n${css(base)}\n${css(late)}\n`
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { writeFileSync(OUT, build()); console.log(`look: ${(build().length / 1024).toFixed(0)} KB`) }
