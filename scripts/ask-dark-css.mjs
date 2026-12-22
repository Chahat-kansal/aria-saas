/**
 * ASK-LOOK-1 — writes src/styles/ask-aria-dark.css from ask-aria-transition.css.
 * The light sheet is a byte-for-byte contract with many literal whites, so dark mode cannot be a few variables;
 * and a hand-written copy would go stale the first time someone adds a card. Every literal light colour in the
 * light sheet gets its dark partner here, under html[data-ax-dark]. ask-dark.test.ts fails when it is out of date.
 *   node scripts/ask-dark-css.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import postcss from 'postcss'

const SRC = new URL('../src/styles/ask-aria-transition.css', import.meta.url)
const OUT = new URL('../src/styles/ask-aria-dark.css', import.meta.url)
const D = 'html[data-ax-dark]'

const VARS = `${D} .ax-surface,${D} .ax-sheet{
  color-scheme:dark;
  --ink:#EDF1F7;--ink2:#A9B4C4;--ink3:#7C8899;
  --blue-d:#9CBDFF;--blue-l:rgba(96,150,255,.15);--blue-b:rgba(120,165,255,.36);
  --amber-l:rgba(227,154,28,.14);--amber-ink:#F0C069;--red-ink:#FFA3A0;
  --card:#171C27;--card2:#1E2533;--bg-surface:#171C27;--bg-elevated:#1E2533;
}
/* cards with inline styles (documents, sharing, recipes) read these; some open outside the Ask surface */
${D}{--ax-c-panel:#171C27;--ax-c-soft:#1E2533;--ax-c-ink:#EDF1F7;--ax-c-muted:#A9B4C4;--ax-c-line:rgba(255,255,255,.14);
  --ax-c-green:#8FCBA8;--ax-c-bad:#FFA3A0;--ax-c-warn:#F0C069;--ax-line:rgba(255,255,255,.14);--ax-bad:#FFA3A0;--ax-go:#2D5240}`
// White type sits on these fills, so they keep the deep blues and amber the light sheet measured.
const FILLS = `${D} .ax-surface{background:linear-gradient(163deg,#0C1018 0%,#101725 40%,#0E1420 70%,#0B0F17 100%)}
${D} .th .av,${D} .m .a.aria,${D} .ph .d{background:linear-gradient(140deg,#1D4FD0,#2563EB)}
${D} .m.me .bub{background:linear-gradient(138deg,#1D4FD0,#2563EB)}
${D} .brow .send2.ready{background:linear-gradient(150deg,#3B7BF0,#1D4FD0);color:#fff}
${D} .brow .send2.stop{background:#F2F4F7;color:#101828}
${D} .ax-room-h span,${D} .nav a .badge{background:#8A5D07}
${D} .hill{background:#121826;box-shadow:none}
${D} .streaks{display:none}
${D} .corona{background:radial-gradient(circle at 50% 42%,#33476F 0%,#22314F 45%,#18233A 70%,rgba(24,35,58,0) 100%);box-shadow:0 0 90px rgba(96,165,250,.22);animation:none}
${D} .figure{background:radial-gradient(circle at 50% 34%,#2B3D60,#1A2742)}
${D} .headline em{background-image:linear-gradient(96deg,#7FA9FF 10%,#AFA2FF 90%)}
${D} .deco .blob{opacity:.35}
${D} .ax-surface.work .deco .blob{opacity:0}`

const num = v => Number(v)
function lightAlpha(c) { const m = /^rgba\(255,\s*255,\s*255,\s*([\d.]+)\)$/.exec(c); return m ? num(m[1]) : null }
function inkAlpha(c) { const m = /^rgba\(16,\s*24,\s*40,\s*([\d.]+)\)$/.exec(c); return m ? num(m[1]) : null }
function greenAlpha(c) { const m = /^rgba\(45,\s*82,\s*64,\s*([\d.]+)\)$/.exec(c); return m ? num(m[1]) : null }
const r2 = n => String(Math.round(n * 100) / 100)

const SURFACE = { '#FFF': 'var(--card)', '#FFFFFF': 'var(--card)', '#F6F9FF': 'var(--card2)', '#F1F5FC': 'var(--card2)', '#F6F7F9': 'var(--card2)', '#FDECEC': 'rgba(226,75,74,.16)' }
const TEXT = { '#8A5D07': '#F0C069', '#8E2C2B': '#FFA3A0', '#2D5240': '#8FCBA8', '#B42318': '#FFA3A0', '#101828': 'var(--ink)', '#9A3B2F': '#FFA3A0' }
const LINE = { '#FFF': 'rgba(255,255,255,.09)', '#FFFFFF': 'rgba(255,255,255,.09)', '#F3DDB3': 'rgba(227,154,28,.4)', '#F3C4C3': 'rgba(226,75,74,.4)' }
const COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g

function swap(value, table, kind) {
  return value.replace(COLOR, c => {
    const hit = table[c.toUpperCase()]
    if (hit) return hit
    const w = lightAlpha(c)
    if (w !== null && kind === 'bg') return `rgba(23,28,39,${r2(Math.max(w, 0.86))})`
    const i = inkAlpha(c)
    if (i !== null) return kind === 'bg' && i >= 0.3 ? 'rgba(0,0,0,.6)' : `rgba(255,255,255,${r2(Math.min(0.18, i * 1.2))})`
    const g = greenAlpha(c)
    if (g !== null) return `rgba(127,184,151,${r2(Math.min(0.5, g * 1.5))})`
    return c
  })
}

/** The dark partner of one declaration, or null when it needs none. */
export function darkDecl(prop, value) {
  let out = value
  if (prop === 'background' || prop === 'background-color') {
    if (/gradient/.test(value)) return null
    // Dark selectors outrank light ones, so a rule that clears a background has to clear it here too.
    if (/^(transparent|none)$/.test(value.trim())) return value
    out = value.trim().toUpperCase() === '#2D5240' ? value : swap(value, SURFACE, 'bg')
  } else if (/^border/.test(prop) && !/radius|collapse/.test(prop)) out = swap(value, { ...LINE, '#2D5240': '#8FCBA8' }, 'line')
  else if (prop === 'color') out = swap(value, TEXT, 'text')
  else if (prop === 'box-shadow') out = value.replace(/rgba\((16,\s*24,\s*40|37,\s*99,\s*235),\s*([\d.]+)\)/g, (_, rgb, a) => (rgb.startsWith('37') && num(a) >= 0.24 ? `rgba(37,99,235,${a})` : `rgba(0,0,0,${r2(Math.min(0.5, num(a) * 3))})`))
  else if (prop.startsWith('--')) out = swap(value, { ...SURFACE, ...TEXT }, value.trim().startsWith('rgba(255') ? 'bg' : 'line')
  else return null
  return out === value ? null : out
}

// Aria's drawn face and the background decoration are pictures, not surfaces.
const SKIP = /\.(hair|head|fringe|eye|smile|torso|lapel|corona|figure|blob|streaks|moire|hill|wave)\b|:root|^\*|^body|^html/

export function buildDark(css) {
  const rules = []
  postcss.parse(css).walkRules(rule => {
    if (rule.parent?.type === 'atrule' && /keyframes/.test(rule.parent.name)) return
    const decls = []
    rule.walkDecls(d => { const v = darkDecl(d.prop, d.value); if (v !== null) decls.push(`${d.prop}:${v}${d.important ? '!important' : ''}`) })
    // A bare element rule (button{background:none}) would outrank .send2 and .go here and strip their colour.
    const sels = rule.selectors.filter(s => !SKIP.test(s) && /[.#\[]/.test(s))
    if (!decls.length || !sels.length) return
    const body = `${sels.map(s => `${D} ${s}`).join(',')}{${decls.join(';')}}`
    rules.push(rule.parent?.type === 'atrule' ? `@${rule.parent.name} ${rule.parent.params}{${body}}` : body)
  })
  return `/* GENERATED by scripts/ask-dark-css.mjs from ask-aria-transition.css. Do not edit: run the script. */\n${VARS}\n${rules.join('\n')}\n${FILLS}\n`
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  writeFileSync(OUT, buildDark(readFileSync(SRC, 'utf8')))
}
