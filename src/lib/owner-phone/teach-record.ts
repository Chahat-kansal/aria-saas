'use client'
/** ARIA-PHONE-9 — watches what he does on Aria's own pages while he is showing her. Only between "Let me show you" and "Done", and only there. */
import type { Snapshot } from '@/lib/errands/guard'
import { LOOK } from '@/lib/errands/look'
import { shown, type Shown } from './teach'

type Frame = Window & typeof globalThis & { Function: FunctionConstructor; __ariaShown?: boolean }
export function watchHim(frame: () => HTMLIFrameElement | null, got: (x: Shown) => void): () => void {
  const off: (() => void)[] = []
  const on = (w: Frame) => {
    const d = w.document, look = (): Snapshot => ({ url: w.location.href, ...(new w.Function('return ' + LOOK)() as Omit<Snapshot, 'url'>) })
    const number = (e: EventTarget | null) => { const x = (e as Element | null)?.closest?.('[data-aria-n]'); return x ? Number(x.getAttribute('data-aria-n')) : null }
    const click = (e: Event) => { try { const p = look(), n = number(e.target); if (n !== null) { const x = shown(p, n, 'click'); if (x) got(x) } } catch { /* the page is going away */ } }
    const change = (e: Event) => {
      const t = e.target as HTMLInputElement | HTMLSelectElement | null; if (!t || /^(checkbox|radio|file|submit|button)$/.test(t.type)) return
      try { const p = look(), n = number(t); if (n === null) return; const sel = t.tagName === 'SELECT' ? (t as HTMLSelectElement).selectedOptions[0]?.text ?? '' : null, x = shown(p, n, sel === null ? 'type' : 'select', sel ?? t.value); if (x) got(x) } catch { /* the page is going away */ }
    }
    // before the page's own code, so that what is written down is what he saw when he pressed it
    d.addEventListener('click', click, true); d.addEventListener('change', change, true); w.__ariaShown = true
    off.push(() => { try { d.removeEventListener('click', click, true); d.removeEventListener('change', change, true); delete w.__ariaShown } catch { /* gone */ } })
  }
  const see = () => { try { const w = frame()?.contentWindow as Frame | null | undefined; if (w && !w.__ariaShown && w.document.body && /^\/(dashboard|owner)/.test(w.location.pathname)) on(w) } catch { /* between two pages */ } }
  see(); const t = window.setInterval(see, 200)
  return () => { window.clearInterval(t); off.forEach(f => f()) }
}
