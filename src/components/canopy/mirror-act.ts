import { says, secret, type Act, type Refusal } from '@/lib/canopy/mirror'

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
export const boxOf = (b: Field) => ({ type: b.type, name: b.name, id: b.id, autocomplete: b.autocomplete, label: [b.getAttribute('aria-label'), (b as HTMLInputElement).placeholder, b.labels?.[0]?.textContent].filter(Boolean).join(' ') })
export const fieldOf = (n: Element): Field | null => (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) ? n as Field : n.closest('label')?.control as Field | null ?? null)
/** The nearest thing around `el` that moves up and down. */
function mover(el: Element): Element | null {
  for (let e: Element | null = el; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(e.ownerDocument.defaultView!.getComputedStyle(e).overflowY)) return e
  return el.ownerDocument.scrollingElement
}

/** CANOPY-MIRROR-2, the shop's side: do what the owner just did, to the same thing, as a hand on this computer would. Says why when it won't. */
export function act(a: Act, node: ((id: number) => Node | null) | null): Refusal | null {
  const n = node?.(a.node), el = (n?.nodeType === 1 ? n : n?.parentElement) as HTMLElement | null, win = el?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined
  if (!el?.isConnected || !win) return 'changed'
  if (el.closest('[data-mirror-private]')) return 'secret'
  if (a.k === 'scroll') { mover(el)?.scrollBy({ top: Math.max(-3000, Math.min(3000, Number(a.dy) || 0)) }); return null }
  if (a.k === 'type') {
    const f = fieldOf(el); if (!f || f.disabled || (f as HTMLInputElement).readOnly) return 'changed'
    if (secret(boxOf(f))) return 'secret'
    const by = f.tagName === 'SELECT' ? win.HTMLSelectElement : f.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement : win.HTMLInputElement
    f.focus(); Object.getOwnPropertyDescriptor(by.prototype, 'value')!.set!.call(f, String(a.text).slice(0, 2000)) // past React, so it hears the change
    f.dispatchEvent(new win.Event('input', { bubbles: true })); f.dispatchEvent(new win.Event('change', { bubbles: true }))
    if (a.enter) { const key = { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true } as KeyboardEventInit; if (f.dispatchEvent(new win.KeyboardEvent('keydown', key)) && f.tagName === 'INPUT') f.form?.requestSubmit(); f.dispatchEvent(new win.KeyboardEvent('keyup', key)) }
    return null
  }
  if (says(el) !== a.says) return 'changed' // the button says something else now: a total moved, or another step came up
  const r = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, view: win, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }, p = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true }
  el.dispatchEvent(new win.PointerEvent('pointerdown', { ...p, buttons: 1 }))
  if (el.dispatchEvent(new win.MouseEvent('mousedown', { ...at, buttons: 1, detail: 1 }))) (el.closest('button,a,input,select,textarea,[tabindex]') as HTMLElement | null)?.focus({ preventScroll: true })
  el.dispatchEvent(new win.PointerEvent('pointerup', p)); el.dispatchEvent(new win.MouseEvent('mouseup', { ...at, detail: 1 })); el.dispatchEvent(new win.MouseEvent('click', { ...at, detail: 1 }))
  return null
}
