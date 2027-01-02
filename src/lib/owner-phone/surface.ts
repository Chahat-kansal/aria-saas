'use client'
/** ARIA-PHONE-8 — the two things she can work on: a page of Aria's own in its window, and a website in the Android app's own view. Both read and pressed the same way. */
import { LOOK } from '@/lib/errands/look'
import type { Snapshot } from '@/lib/errands/guard'
import { native } from './native'

export interface Spot { l: number; t: number; w: number; h: number }
export interface Surface {
  read(): Promise<Snapshot>
  /** Brings control `n` into view and says where it is on the phone's screen. */
  spot(n: number): Promise<Spot | null>
  /** The words on it now. Asked again just before it is pressed: a page can change a button after it was read. */
  words(n: number): Promise<string>
  /** Answers with a question the page itself asked ("Delete this?"), which was answered no. */
  press(n: number, sure?: boolean): Promise<string | null>
  type(n: number, text: string, enter: boolean): Promise<void>
  select(n: number, text: string): Promise<boolean>
  open(address: string): Promise<void>
  /** One screen down, or back to the top. */
  scroll(top?: boolean): Promise<void>
  back(): Promise<void>
}
const nap = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

type Frame = Window & typeof globalThis & { Function: FunctionConstructor }
export function ariaSurface(o: { frame: () => HTMLIFrameElement | null; go: (href: string) => void }): Surface {
  const win = () => { const w = o.frame()?.contentWindow as Frame | null | undefined; if (!w) throw new Error('the page is closed'); void w.document; return w }
  const at = (n: number) => win().document.querySelector<HTMLElement>('[data-aria-n="' + Number(n) + '"]')
  const need = (n: number) => { const e = at(n); if (!e) throw new Error('it is no longer on the page'); return e }
  /** Until the page has stopped changing for a moment, though not for ever: some pages never stop. */
  const calm = async (most = 3500) => {
    const t0 = performance.now(); let last = t0
    const d = win().document, w = new MutationObserver(l => { if (l.some(m => !(m.target as Element).closest?.('.al-desk,.al-stage'))) last = performance.now() })
    w.observe(d.documentElement, { childList: true, subtree: true, characterData: true })
    await nap(220); while (performance.now() - last < 320 && performance.now() - t0 < most) await nap(60)
    w.disconnect()
  }
  const ready = async () => {
    for (const t0 = performance.now(); performance.now() - t0 < 12_000; await nap(120)) {
      try { const d = win().document, m = d.getElementById('main-content') ?? d.body; if (d.readyState === 'complete' && (m?.textContent ?? '').trim().length > 24 && o.frame()?.closest('.ap-win')?.hasAttribute('data-up')) break } catch { /* between two pages */ }
    }
    await calm()
  }
  /** React keeps its own copy of a box's value and listens for the browser's own setter. */
  const put = (e: HTMLElement, v: string) => { const w = win(), P = e.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement : e.tagName === 'SELECT' ? w.HTMLSelectElement : w.HTMLInputElement; Object.getOwnPropertyDescriptor(P.prototype, 'value')!.set!.call(e, v); e.dispatchEvent(new w.Event('input', { bubbles: true })) }
  return {
    read: async () => { await ready(); const w = win(); w.document.documentElement.dataset.ariaLive = '' /* the page's own little Aria steps aside: there is only one of her */; return { url: w.location.href, ...(new w.Function('return ' + LOOK)() as Omit<Snapshot, 'url'>) } },
    spot: async n => {
      const e = at(n), f = o.frame(); if (!e || !f) return null
      e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
      // a smooth scroll starts late and ends slowly: still for a fifth of a second, or she would stand on the box beside it
      for (let y = NaN, still = 0, k = 0; k < 36 && still < 4; k++) { const t = e.getBoundingClientRect().top; still = Math.abs(t - y) < 0.5 ? still + 1 : 0; y = t; await nap(50) }
      const r = e.getBoundingClientRect(), b = f.getBoundingClientRect(), k = b.width / (f.offsetWidth || b.width)
      return { l: b.left + r.left * k, t: b.top + r.top * k, w: r.width * k, h: r.height * k }
    },
    words: async n => { const e = at(n); return e ? (e.innerText || (e as HTMLInputElement).value || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim() : '' },
    press: async (n, sure = false) => {
      const w = win(), e = need(n), r = e.getBoundingClientRect(), p = { bubbles: true, cancelable: true, view: w, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }
      let asked: string | null = null
      const was = w.confirm; w.confirm = q => { if (sure) return true; asked = String(q ?? 'Are you sure?'); return false }
      try {
        for (const [T, k] of [[w.PointerEvent, 'pointerdown'], [w.MouseEvent, 'mousedown'], [w.PointerEvent, 'pointerup'], [w.MouseEvent, 'mouseup']] as const) e.dispatchEvent(new T(k, { ...p, ...(T === w.PointerEvent ? { pointerId: 1, isPrimary: true, pointerType: 'touch' } : {}) }))
        e.focus({ preventScroll: true }); e.click(); await nap(60)
      } finally { try { w.confirm = was } catch { /* it has gone to another page */ } }
      await nap(160)
      return asked
    },
    type: async (n, text, enter) => {
      const e = need(n) as HTMLInputElement; e.focus({ preventScroll: true })
      if (/^(date|time|datetime-local|month|week|number|color|range)$/.test(e.type) || e.isContentEditable) { if (e.isContentEditable) { e.textContent = text; e.dispatchEvent(new (win().Event)('input', { bubbles: true })) } else put(e, text) }
      else { const step = Math.max(1, Math.ceil(text.length / 40)); put(e, ''); for (let i = step; i < text.length + step; i += step) { put(e, text.slice(0, i)); await nap(26) } }
      e.dispatchEvent(new (win().Event)('change', { bubbles: true }))
      if (enter) { const w = win(); for (const k of ['keydown', 'keyup']) e.dispatchEvent(new w.KeyboardEvent(k, { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true } as KeyboardEventInit)); e.form?.requestSubmit?.() } else { e.dispatchEvent(new (win().FocusEvent)('focusout', { bubbles: true })) }
      await nap(160)
    },
    select: async (n, text) => {
      const e = need(n) as HTMLSelectElement, t = text.toLowerCase(), l = Array.from(e.options ?? []), hit = l.find(x => x.text.trim().toLowerCase() === t) ?? l.find(x => x.text.toLowerCase().includes(t))
      if (!hit) return false
      put(e, hit.value); e.dispatchEvent(new (win().Event)('change', { bubbles: true })); await nap(160); return true
    },
    open: async href => { o.go(href); await nap(500); await ready() },
    scroll: async top => { const d = win().document, l = [d.getElementById('main-content'), d.scrollingElement, ...Array.from(d.querySelectorAll<HTMLElement>('main,[data-scroll],.aria-main'))].filter((x): x is HTMLElement => !!x && x.scrollHeight > x.clientHeight + 40); if (top) l.forEach(x => x.scrollTo({ top: 0, behavior: 'smooth' })); else l[0]?.scrollBy({ top: l[0].clientHeight * 0.8, behavior: 'smooth' }); await nap(top ? 800 : 500) },
    back: async () => { win().history.back(); await nap(600) },
  }
}

/** A website, in the Android app's own view. It shares nothing with Aria's pages; she can only use these few verbs on it. */
export function siteSurface(hole: () => Spot): Surface {
  const ask = async <T,>(cmd: string, arg: unknown, ms = 20_000) => { const r = await native<T>(cmd, arg, ms); if (r === null) throw new Error('the website did not answer'); return r }
  const inHole = (r: Spot): Spot => { const h = hole(); return { l: h.l + r.l, t: h.t + r.t, w: r.w, h: r.h } }
  return {
    read: async () => { await nap(300); return ask<Snapshot>('siteRead', null) },
    spot: async n => { const r = await native<Spot>('siteSpot', n); return r ? inHole(r) : null },
    words: async n => String(await native<string>('siteWords', n) ?? ''),
    press: async n => { await ask('sitePress', n); await nap(900); return null },
    type: async (n, text, enter) => { if (await ask<boolean>('siteType', { n, text, enter }) !== true) throw new Error('that box did not take it'); await nap(enter ? 1200 : 250) },
    select: async (n, text) => (await ask<boolean>('siteSelect', { n, text })) === true,
    open: async url => { await ask('siteOpen', { url, ...hole() }, 35_000) },
    scroll: async top => { await ask('siteScroll', { top: !!top }); await nap(400) },
    back: async () => { await ask('siteBack', null); await nap(900) },
  }
}
