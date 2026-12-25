/**
 * NEW LOOK — gives every colour typed into a page its colour in the new look. A page's own code is never changed: the painter notes the
 * new colour beside the old one, and leaves no trace when the look is turned off. Runs before the browser draws, so nothing flashes.
 */
export type RGBA = [number, number, number, number]
type Kind = 'text' | 'bg' | 'line'

export function parseColour(s: string): RGBA | null {
  if (s === 'white') return [255, 255, 255, 1]; if (s === 'black') return [0, 0, 0, 1]
  let m = s.match(/^#([0-9a-f]{3,8})$/i)
  if (m) { let h = m[1]; if (h.length < 6) h = [...h].map(c => c + c).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? +(parseInt(h.slice(6), 16) / 255).toFixed(3) : 1] }
  m = s.match(/^rgba?\(([\d., ]+)\)$/i); if (!m) return null
  const n = m[1].split(',').map(Number); return n.length >= 3 && n.every(Number.isFinite) ? [n[0], n[1], n[2], n[3] ?? 1] : null
}
function hsl([r0, g0, b0]: RGBA) { const r = r0 / 255, g = g0 / 255, b = b0 / 255, x = Math.max(r, g, b), n = Math.min(r, g, b), l = (x + n) / 2, d = x - n; if (!d) return [0, 0, l * 100]; const s = d / (1 - Math.abs(2 * l - 1)), h = x === r ? ((g - b) / d) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, s * 100, l * 100] }
/** Facebook blue, Google's four, WhatsApp green and the like stay themselves. */
const BRANDS = new Set(['#1877f2', '#4285f4', '#25d366', '#ff0000', '#e1306c', '#0a66c2', '#1da1f2', '#ea4335', '#fbbc05', '#34a853'].map(c => parseColour(c)!.slice(0, 3).join()))
const n3 = (v: number) => String(+v.toFixed(3))

export type Fill = 'ACCENT' | 'WARN' | 'BAD' | 'COOL' | 'WHITE' | 'PAPER'
export const FILLS: Record<Fill, [bg: string, ink: string]> = {
  ACCENT: ['var(--nx-lime)', 'var(--nx-lime-ink)'], WARN: ['var(--nx-warn-fill)', 'var(--nx-lime-ink)'], BAD: ['var(--nx-stop)', 'var(--nx-on-stop)'], COOL: ['var(--nx-raise)', 'var(--nx-ink)'], WHITE: ['var(--nx-card)', 'var(--nx-ink)'], PAPER: ['var(--nx-ground)', 'var(--nx-ink)'],
}
export const isFill = (v: string | null): v is Fill => !!v && v in FILLS

/** The new colour, a FILL that brings its own ink, or null to leave it alone. */
export function recolour(c: RGBA, kind: Kind): string | null {
  const [r, g, b, a] = c, [h, s, l] = hsl(c); if (BRANDS.has([r, g, b].join()) || a === 0) return null
  const grey = s < 12 || (r > 225 && g > 220 && b > 215), name = grey ? 'grey' : h < 18 || h >= 340 ? 'red' : h < 62 ? 'amber' : h < 178 ? 'green' : 'cool'
  const of = (red: string | null, amber: string, green: string, cool: string) => ({ red, amber, green, cool, grey: null })[name]
  if (kind === 'text') {
    if (l < 22 && (s < 45 || l < 9)) return 'var(--nx-ink)' // dark ink was for a pale page, which is dark now; a bright fill's own ink wins over this
    if (l < 45 && !grey && s > 35) return of('var(--nx-bad)', 'var(--nx-warn)', 'var(--nx-lit)', 'var(--nx-cool)')
    if (grey) { const v = (l / 100) * a; return v >= 0.76 ? 'var(--nx-ink)' : v >= 0.56 ? 'var(--nx-soft)' : 'var(--nx-mute)' }
    if (s < 22) return l > 80 ? 'var(--nx-ink)' : l > 60 ? 'var(--nx-soft)' : 'var(--nx-mute)'
    return of('var(--nx-bad)', 'var(--nx-warn)', h > 135 && h < 150 && s > 55 ? 'var(--nx-good)' : 'var(--nx-lit)', 'var(--nx-cool)')
  }
  if (kind === 'line') { if (grey || l < 24) return 'var(--nx-line)'; const k = n3(Math.min(0.55, a)); return of(`rgb(255 133 115/${k})`, `rgb(240 163 94/${k})`, 'var(--nx-line)', 'var(--nx-line)') }
  if (a < 0.5) { // a tint
    if (grey) return l > 60 ? `rgb(var(--nx-rgb)/${n3(a)})` : null; if (l < 24) return null
    const k = n3(a * 0.75); return of(`rgb(255 133 115/${k})`, `rgb(240 163 94/${k})`, `rgb(var(--nx-rgb)/${n3(0.03 + a * 0.3)})`, 'rgb(var(--nx-rgb)/.07)')
  }
  if (l < 7.6) return 'var(--nx-ground)'; if (l < 13.5) return 'var(--nx-card)'; if (l < 24 && (s < 60 || name === 'cool')) return 'var(--nx-raise)'
  if (grey) return l > 98.5 ? 'WHITE' : l > 94 ? 'PAPER' : l > 85 ? 'var(--nx-raise)' : l > 40 ? 'var(--nx-bar)' : 'var(--nx-raise)'
  if (l > 85) return of('rgb(255 133 115/.12)', 'rgb(240 163 94/.12)', 'rgb(217 245 78/.08)', 'var(--nx-raise)') // a pale notice stays a quiet one
  return of(a < 0.95 ? null : 'BAD', 'WARN', 'ACCENT', 'COOL')
}

const PRESS = 'button,a,[role=button],label,summary', memo = new Map<string, string | null>()
const look = (v: string, k: Kind) => { const id = k + v; let r = memo.get(id); if (r === undefined) { const c = v ? parseColour(v) : null; r = c ? recolour(c, k) : null; memo.set(id, r) } return r }
/** A switch keeps its colour; a button gets the button's. */
const isSwitch = (e: Element) => e.getAttribute('role') === 'switch' || (e.childElementCount === 1 && !e.textContent && !e.querySelector('svg,img'))
/** Colours named in the app's own sheet that are lime in the new look: what is written on them has to be dark. */
const LIME = /^var\(--(?:violet|cyan|accent|gradient-aria|success)\b(?!-)/
const SIDES = ['top', 'right', 'bottom', 'left'] as const
type Painted = (HTMLElement | SVGElement) & { __nx?: string }

export function paint(el: Painted) {
  const st = el.style; if (!st) return
  if (el.closest('[data-own]:not([data-own="self"])') || el.dataset.own) return // colours the owner chose (a price ticket, a staff member) are theirs
  const stroke = el instanceof SVGElement ? el.getAttribute('stroke') ?? '' : '', fill = el instanceof SVGElement ? el.getAttribute('fill') ?? '' : ''
  if (!st.length && !stroke && !fill) { if (el.__nx) wash(el); return }
  const sides = SIDES.map(s => st.getPropertyValue(`border-${s}-color`)), image = st.backgroundImage, named = (st.getPropertyValue('background') || st.backgroundColor).match(LIME)
  const key = [st.color, st.backgroundColor, image, named?.[0] ?? '', ...sides, stroke, fill].join('|'); if (el.__nx === key) return
  if (el.__nx) wash(el)
  el.__nx = key
  const mark: string[] = [], set = (m: string, v: string) => { mark.push(m); st.setProperty('--n' + m, v) }
  const text = LIME.test(st.color) ? 'var(--nx-lit)' : look(st.color, 'text'); if (text) set('c', text)
  const press = el.matches(PRESS), main = press && document.documentElement.dataset.shop === 'on' && st.backgroundColor === 'rgb(0, 106, 255)' // behind the till the main button is blue; in the shop it is lime
  const bg = main ? 'ACCENT' : look(st.backgroundColor, 'bg')
  if (named && press && !isSwitch(el)) { set('g', 'var(--nx-on)'); set('i', 'var(--nx-on-ink)') } else if (named) set('i', 'var(--nx-lime-ink)')
  if (isFill(bg)) {
    if (bg === 'WHITE' || bg === 'PAPER') { // the knob of a switch and the white behind a QR code stay white
      const round = st.borderRadius === '50%' || el.classList.contains('rounded-full'), holds = el.firstElementChild?.matches('img,svg,canvas')
      if (press) { set('b', 'var(--nx-raise)'); set('i', 'var(--nx-ink)') } else if (!round && !holds) set('b', FILLS[bg][0])
    } else { const button = bg === 'ACCENT' && press && !isSwitch(el); set('b', button ? 'var(--nx-on)' : FILLS[bg][0]); set('i', button ? 'var(--nx-on-ink)' : FILLS[bg][1]) }
  } else if (bg) set('b', bg)
  if (image.includes('gradient(')) {
    const cs = (image.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? []).map(parseColour).filter((c): c is RGBA => !!c), solid = cs.filter(c => c[3] >= 0.5), to = solid.map(c => recolour(c, 'bg'))
    if (cs.length && !/url\(/.test(image)) {
      if (press && to.some(t => t === 'ACCENT' || t === 'COOL')) { set('g', 'var(--nx-on)'); set('i', 'var(--nx-on-ink)') }
      else if (!press && st.minHeight) set('g', 'var(--nx-ground)')
      else if (!press && !to.some(isFill)) set('g', solid.length || el.childElementCount ? 'var(--nx-card)' : 'transparent')
      else if (!press && to.includes('ACCENT')) { set('g', 'var(--nx-lime)'); set('i', 'var(--nx-lime-ink)') }
    }
  }
  const lines = sides.map(s => look(s, 'line'))
  if (lines[0] && lines.every(l => l === lines[0])) set('l', lines[0]); else lines.forEach((l, i) => { if (l) set('l' + i, l) })
  if (stroke[0] === '#' || stroke.startsWith('rgb')) { const v = look(stroke, 'text'), c = parseColour(stroke); if (v && c && c[3] === 1 && hsl(c)[1] > 12) set('s', v) }
  if (fill[0] === '#' || fill.startsWith('rgb')) { const v = look(fill, 'text'), c = parseColour(fill); if (v && c && hsl(c)[2] > 22) set('f', v) }
  if (mark.length) el.setAttribute('data-nx', mark.join(' '))
}
function wash(el: Painted) { for (const m of (el.getAttribute('data-nx') ?? '').split(' ')) if (m) el.style.removeProperty('--n' + m); el.removeAttribute('data-nx'); delete el.__nx }

/** Paints what is on the page now and whatever arrives later. Returns the way to undo it. */
export function startPainting(root: HTMLElement = document.body) {
  const all = (n: ParentNode) => n.querySelectorAll<Painted>('[style],svg [stroke],svg [fill]').forEach(paint)
  all(root)
  const eye = new MutationObserver(list => { for (const m of list) { if (m.type === 'attributes') paint(m.target as Painted); else m.addedNodes.forEach(n => { if (n instanceof Element) { paint(n as Painted); all(n) } }) } })
  eye.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'stroke', 'fill'] })
  return () => { eye.disconnect(); root.querySelectorAll<Painted>('[data-nx]').forEach(wash) }
}
