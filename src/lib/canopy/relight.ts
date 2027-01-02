/**
 * CANOPY-AIR-2 — pages inside the light Canopy, made light (founder, 2 Jan 2027: "yes for the light pages").
 * Aria's light mode covers the colours that come from its own settings. Hundreds of older screens also have dark colours written straight into them,
 * which light mode cannot reach. This reads what each part of a page really looks like and gives the dark ones their light version, and turns Aria's
 * greens and blues into the look's own colour. It works by adding marks and one style sheet, so nothing in the page is edited and taking it off puts
 * every page back exactly. It only ever runs inside a light Canopy window, and never on the Till: nothing may run beside a sale.
 */
export interface Ink { accent: string; ink: string; base: string }
export type C = [r: number, g: number, b: number, a: number]
const DONE = 'data-cl', SHEET = 'canopy-relight'
export const parse = (s: string): C | null => {
  const m = s.match(/^rgba?\(([^)]+)\)$/); if (m) { const n = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return n.length >= 3 && n.every(x => !Number.isNaN(x)) ? [n[0], n[1], n[2], n[3] ?? 1] : null }
  const h = s.match(/^#([0-9a-f]{6})$/i); if (h) return [parseInt(h[1].slice(0, 2), 16), parseInt(h[1].slice(2, 4), 16), parseInt(h[1].slice(4), 16), 1]
  const k = s.match(/^color\(srgb ([^)]+)\)$/); if (k) { const n = k[1].split(/[\s/]+/).filter(Boolean).map(Number); return n.length >= 3 && n.every(x => !Number.isNaN(x)) ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : null }
  return null
}
export const css = (c: C) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${+c[3].toFixed(3)})`
const lin = (v: number) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }
const lum = (c: C) => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2])
export const over = (f: C, b: C): C => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1) as C
export const contrast = (f: C, b: C) => { const x = lum(over(f, b)), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
const hsl = (c: C) => { const [r, g, b] = [c[0] / 255, c[1] / 255, c[2] / 255], M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2, d = M - m; return { h: d === 0 ? 0 : 60 * (M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4), s: d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l } }
/** Aria's own greens (sage, forest) and the blue of its light mode. A plain green tick or a red warning is not one of them: those mean something. */
export const isBrand = (c: C) => { const { h, s, l } = hsl(c); return (h > 138 && h < 172 && s > .17 && s < .56 && l > .17 && l < .86) || (h > 150 && h < 163 && s > .5 && s < .8 && l > .2 && l < .38) || (h > 210 && h < 222 && s > .97 && l > .28 && l < .52) }
const isDark = (c: C) => hsl(c).l < .2, isPale = (c: C) => { const { s, l } = hsl(c); return l > .86 || (l > .56 && s < .22) }
const WHITE: C = [255, 255, 255, 1]
const inked = (i: Ink, a: number): C => { const k = parse(i.ink)!; return [k[0], k[1], k[2], a] }
const accented = (i: Ink, a: number): C => { const k = parse(i.accent)!; return [k[0], k[1], k[2], a] }
/** The light version of something's ground. `back` is the light ground it lies on, `was` the one it lay on before. Null: leave it alone. */
export function ground(c: C, back: C, was: C, size: { area: number; small: boolean; wide: boolean; button?: boolean }, i: Ink): C | null {
  if (c[3] < .01) return null
  const q = hsl(c)
  if (size.button && size.small && c[3] > .9 && q.l > .85 && q.s < .4 && lum(was) < .1) return accented(i, 1) // the one bright button on a dark page is its main one
  if (size.small && c[3] > .9 && q.l >= .86 && q.l < .96 && q.h > 130 && q.h < 172 && q.s > .2) return accented(i, .12) // the pale green behind a chosen tab
  if (size.wide && c[3] > .9 && q.l > .92 && q.l < .995 && lum(was) > .8) return parse(i.base)!
  if (isBrand(c) && !(isDark(c) && !size.small)) return accented(i, c[3] < .6 ? Math.min(c[3], .16) : 1)
  if (isDark(c)) {
    if (c[3] < .6) return size.area > 250000 ? null : inked(i, c[3] * .1) // a shade, or the veil behind a pop-up
    if (size.small && lum(was) > .5 && c[3] > .9) return null // a dark button that was always on a light page
    return size.wide ? parse(i.base)! : lum(back) > .97 ? inked(i, .045) : WHITE
  }
  if (isPale(c) && c[3] <= .3 && lum(was) < .2) return size.area > 16000 && lum(back) < .97 ? WHITE : inked(i, Math.max(.035, Math.min(.1, c[3] * .7)))
  return null
}
/** The light version of writing, or of a line in a drawing, on the ground it now lies on. */
export function writing(c: C, back: C, i: Ink, need = 4.5): C | null {
  if (c[3] < .05) return null
  if (lum(back) < .36) return contrast(c, back) < 4.5 && contrast(WHITE, back) > contrast(c, back) ? WHITE : null
  if (isBrand(c)) return accented(i, Math.max(c[3], .9))
  if (isPale(c)) { const q = hsl(c).l; return inked(i, c[3] > .8 ? (q > .8 ? 1 : .68) : Math.max(.64, Math.min(.9, c[3] + .12))) }
  if (contrast(c, back) >= need) return null
  const o = over(c, back); let k: C = [o[0], o[1], o[2], 1]
  for (let n = 0; n < 24 && contrast(k, back) < need; n++) k = [k[0] * .92, k[1] * .92, k[2] * .92, 1]
  return k
}
/** The light version of an outline. */
export function outline(c: C, i: Ink): C | null {
  if (c[3] < .01) return null
  if (isBrand(c)) return accented(i, c[3] < .6 ? Math.max(.14, c[3] * .8) : c[3])
  return isPale(c) && c[3] < .6 ? inked(i, Math.max(.08, Math.min(.18, c[3]))) : isDark(c) && c[3] > .5 ? inked(i, .12) : null
}
const COLOUR = /rgba?\([^)]+\)|color\(srgb [^)]+\)/g
/** The Till and the screens that face customers: never touched. */
export const offLimits = (path: string) => /^\/pos\/(terminal|customer-display|shop|register)/.test(path)

/** Makes the page light and keeps it light as it changes. Returns the way to take it all off again. */
export function relight(doc: Document, i: Ink): () => void {
  const w = doc.defaultView; if (!w || !doc.body) return () => {}
  const sheet = doc.createElement('style'); sheet.id = SHEET; sheet.media = 'screen'; doc.head.append(sheet)
  const rules = new Map<string, string>(), lit = new WeakMap<Element, { was: C | null; now: C | null }>(), seen = new WeakMap<Element, string>()
  const base = parse(i.base)!
  // Rules are added once and shared: a page has a few dozen colours, however long it is.
  const mark = (prop: string, value: string) => { const key = prop + value; let id = rules.get(key); if (!id) { id = 'c' + rules.size.toString(36); rules.set(key, id); fresh.push(`:is([${DONE}~="${id}"], #_#_#_) { ${prop}:${value} !important; }`) } return id }
  const fresh: string[] = [] // written together after looking: a new rule in the middle would make the browser work everything out again
  const looks = (e: Element) => { const s = (e as HTMLElement).style; return (e.getAttribute('class') ?? '') + '|' + (s ? s.background + s.backgroundColor + s.color + s.border + s.borderColor : '') + '|' + (e.getAttribute('fill') ?? '') + (e.getAttribute('stroke') ?? '') }
  const keep = (e: Element) => !!e.closest('[data-own-colours], iframe, canvas, video, picture')
  function backOf(e: Element | null): { was: C | null; now: C | null } { for (; e; e = e.parentElement) { const l = lit.get(e); if (l) return l } return { was: base, now: base } }
  function one(e: Element) {
    const s = w!.getComputedStyle(e), up = backOf(e.parentElement), ids: string[] = []
    const svg = e.namespaceURI === 'http://www.w3.org/2000/svg'
    if (svg) {
      lit.set(e, up); if (!up.now || e.tagName === 'svg' && !e.hasAttribute('fill') && !e.hasAttribute('stroke')) return ids
      for (const p of ['fill', 'stroke'] as const) { const c = parse(s[p]); if (!c || e.getAttribute(p) === 'currentColor') continue; const t = e.tagName === 'text' || e.tagName === 'tspan' ? writing(c, up.now, i) : isBrand(c) ? accented(i, c[3]) : isPale(c) ? inked(i, c[3] < .4 ? Math.max(.08, c[3]) : .6) : null; if (t) ids.push(mark(p, css(t))) }
      return ids
    }
    const c = parse(s.backgroundColor) ?? [0, 0, 0, 0] as C, img = s.backgroundImage, clip = s.webkitBackgroundClip === 'text' || s.backgroundClip === 'text'
    let was = up.was, now = up.now
    if ((c[3] > 0 || img !== 'none') && !clip) {
      const h = e as HTMLElement, W = h.offsetWidth, H = h.offsetHeight, size = { area: W * H, small: H <= 72 && W <= 460, wide: W > w!.innerWidth * .9 || W * H > w!.innerWidth * w!.innerHeight * .55, button: /^(BUTTON|A)$/.test(h.tagName) }
      const u = up.now ?? base, v = up.was ?? base
      if (c[3] > 0) { const g = ground(c, u, v, size, i); if (g) ids.push(mark('background-color', css(g))); now = over(g ?? c, u); was = over(c, v) }
      if (img.includes('url(')) now = was = null // a photo: what is written on it stays as it is
      else if (img !== 'none') {
        let first: C | null = null, orig: C | null = null
        const next = img.replace(COLOUR, m => { const k = parse(m); if (!k) return m; const g = isPale(k) && k[3] <= .3 && lum(was ?? v) < .2 ? (/rgba?\((127|45|90|122), ?(184|82|149)/.test(img) ? [255, 255, 255, .7] as C : inked(i, .05)) : ground(k, now ?? u, was ?? v, size, i) ?? k; if (!first || g[3] > first[3]) { first = g; orig = k } return css(g) })
        if (next !== img) ids.push(mark('background-image', next))
        if (first && orig) { now = over(first, now ?? u); was = over(orig, was ?? v) }
      }
    }
    lit.set(e, { was, now })
    if (clip && img !== 'none' && now) { const on = now, next = img.replace(COLOUR, m => { const k = parse(m), g = k && writing(k, on, i); return g ? css(g) : m }); if (next !== img) ids.push(mark('background-image', next)) }
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map(x => ({ on: parseFloat(s.getPropertyValue(`border-${x.toLowerCase()}-width`)) > 0, v: s.getPropertyValue(`border-${x.toLowerCase()}-color`) }))
    if (sides.some(x => x.on)) { const next = sides.map(x => { const k = x.on ? parse(x.v) : null, g = k && outline(k, i); return g ? css(g) : x.v }); if (next.some((n, k) => n !== sides[k].v)) ids.push(mark('border-color', next.join(' '))) }
    // Colour is passed down, so every part gets its own answer: the ground below it may be different.
    const t = parse(s.color); if (t && now && !clip && !onPhoto(e)) { const g = writing(t, now, i, parseFloat(s.fontSize) >= 22 ? 3 : 4.5); if (g) ids.push(mark('color', css(g))) }
    return ids
  }
  /** White writing that floats over a picture must stay white. */
  function onPhoto(e: Element) {
    for (let n: Element | null = e, k = 0; n && k < 5; n = n.parentElement, k++) { if (w!.getComputedStyle(n).position !== 'absolute') continue; const pic = n.parentElement?.querySelector(':scope > img, :scope > video, :scope > picture, :scope > * > img'); if (pic) { const a = pic.getBoundingClientRect(), b = e.getBoundingClientRect(); return b.width > 0 && b.left >= a.left - 2 && b.right <= a.right + 2 && b.top >= a.top - 2 && b.bottom <= a.bottom + 2 } }
    return false
  }
  function run(roots: Element[]) {
    const light = doc.documentElement.getAttribute('data-theme') === 'light' && !offLimits(w!.location.pathname)
    if (sheet.disabled === light) sheet.disabled = !light // dark was picked for this page, or this is the Till
    if (!light) return
    const all: Element[] = []
    for (const r of roots) if (r.isConnected && !keep(r)) for (const e of [r, ...r.querySelectorAll('*')]) if (!/^(SCRIPT|STYLE|BR|IMG|IFRAME|CANVAS|VIDEO)$/.test(e.tagName) && !(e.closest('[data-own-colours]'))) all.push(e)
    if (!all.length) return
    // Read the page as it was written: our marks off, and nothing fading between colours while we look.
    doc.documentElement.setAttribute('data-cl-read', ''); for (const e of all) e.removeAttribute(DONE)
    const out = all.map(e => { seen.set(e, looks(e)); return one(e) })
    all.forEach((e, n) => { if (out[n].length) e.setAttribute(DONE, out[n].join(' ')) })
    if (fresh.length) sheet.append(fresh.splice(0).join('\n') + '\n')
    void doc.body.offsetWidth; doc.documentElement.removeAttribute('data-cl-read')
  }
  sheet.append('html[data-cl-read] *, html[data-cl-read] *::before, html[data-cl-read] *::after { transition:none !important; }\n')
  let path = w.location.pathname
  const watch = new (w as Window & typeof globalThis).MutationObserver(list => {
    if (path !== w.location.pathname) { path = w.location.pathname; run([doc.body]); watch.takeRecords(); return }
    const roots = new Set<Element>()
    for (const m of list) {
      if (m.type === 'childList') { m.addedNodes.forEach(n => { if (n.nodeType === 1 && doc.body.contains(n)) roots.add(n as Element) }); continue }
      const e = m.target as Element
      if (e === doc.documentElement || e === doc.body) { if (m.attributeName === 'data-theme' || (m.attributeName === 'class' && seen.get(e) !== looks(e))) { seen.set(e, looks(e)); roots.add(doc.body) } continue }
      if (seen.get(e) !== looks(e)) roots.add(e) // moving or fading is not a new colour
    }
    const top = [...roots].filter(r => { for (let p = r.parentElement; p; p = p.parentElement) if (roots.has(p)) return false; return true })
    if (top.length) { run(top); watch.takeRecords() }
  })
  // CANOPY-AIR-5 — a page's own colours can arrive after the page: Studio's wait for a web font. Read too early, its writing went dark and its black ground
  // came after. So when a style sheet that is not ours lands (or gives up), the whole page is read again, once for a burst of them.
  let soon: ReturnType<typeof setTimeout> | undefined
  const landed = (e: Event) => { const t = e.target as Element | null; if (!t || !/^(STYLE|LINK)$/.test(t.tagName ?? '') || t === sheet || t.id === 'canopy-light' || (t.tagName === 'LINK' && !/stylesheet/.test((t as HTMLLinkElement).rel))) return; clearTimeout(soon); soon = setTimeout(() => { run([doc.body]); watch.takeRecords() }, 30) }
  doc.addEventListener('load', landed, true); doc.addEventListener('error', landed, true)
  seen.set(doc.documentElement, looks(doc.documentElement)); seen.set(doc.body, looks(doc.body))
  run([doc.body])
  watch.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'fill', 'stroke'] })
  return () => { clearTimeout(soon); doc.removeEventListener('load', landed, true); doc.removeEventListener('error', landed, true); watch.disconnect(); sheet.remove(); doc.querySelectorAll(`[${DONE}]`).forEach(e => e.removeAttribute(DONE)) }
}
