'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tapInstruction } from '@/lib/aria/tap-instruction'
import { PageFrame, type PageFrameHandle, type Tapped } from './PageFrame'

/**
 * GAPS-1 (C1, C10, C11, Q4) — A DOCUMENT WITH ROOM TO WORK. Full screen on a phone, the right half beside the chat on
 * a computer. Tap any words in it and type what they should say, or just say what to change: that box is always there,
 * so a file that is only a picture (a voucher, a drawing) can be changed too. Each change goes through the document's
 * own edit route, so it becomes a new version and the old one is one tap away.
 *
 * The frame has NO allow-scripts: nothing in the document can run. An interactive page (scripts on) never opens here.
 */
export type DocEdit = { instruction: string; find?: string; text?: string; nth?: number }

export default function DocPane({ title, html, layout, picture, busy, message, onEdit, onClose }: { title: string; html: string; layout?: string | null; /** The page is only a picture of the file. */ picture?: boolean; busy: boolean; message: string; onEdit: (edit: DocEdit) => Promise<boolean>; onClose: () => void }) {
  const page = useRef<PageFrameHandle>(null)
  const [target, setTarget] = useState<Tapped | null>(null)
  const [wish, setWish] = useState('')
  const [how, setHow] = useState<'replace' | 'change'>('replace')
  const [zoom, setZoom] = useState(1)
  const field = useRef<HTMLTextAreaElement>(null)

  const clear = useCallback(() => { page.current?.clear(); setTarget(null); setWish('') }, [])
  const onKey = useCallback((e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null
    if (e.key === 'Escape') { onClose(); return }
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
    if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) { e.preventDefault(); page.current?.move(1) }
    if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); page.current?.move(-1) }
  }, [onClose])
  useEffect(() => { document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey) }, [onKey])
  useEffect(() => { clear() }, [html, clear])

  const tapped = (t: Tapped | null) => {
    if (picture || busy) { page.current?.clear(); field.current?.focus(); return }
    setTarget(t)
    if (!t) { if (target) setWish(''); return }
    setWish(how === 'replace' ? t.words : '')
    setTimeout(() => field.current?.focus(), 0)
  }
  const swap = !!target && how === 'replace'
  const same = swap && wish.trim() === target.words
  const send = async () => {
    const w = wish.trim()
    if (!w || same || busy) return
    // The new words show on the page while they are saved, and come off again if they could not be.
    const undo = swap ? page.current?.put(w) : undefined
    if (await onEdit(target ? { instruction: tapInstruction(target.words, how, w), find: target.words, nth: target.nth, ...(swap ? { text: w } : {}) } : { instruction: w })) clear()
    else undo?.()
  }

  return createPortal(
    <div className="aria-docpane" role="dialog" aria-label={title}>
      <style>{CSS}</style>
      <header>
        <b>{title}</b>
        <button type="button" aria-label="Smaller" disabled={zoom <= 1} onClick={() => setZoom(z => Math.max(1, z / 1.4))}>−</button>
        <button type="button" aria-label="Bigger" disabled={zoom >= 3.5} onClick={() => setZoom(z => Math.min(4, z * 1.4))}>+</button>
        <button type="button" aria-label="Previous page" onClick={() => page.current?.move(-1)}>↑</button>
        <button type="button" aria-label="Next page" onClick={() => page.current?.move(1)}>↓</button>
        <button type="button" aria-label="Close" onClick={onClose}>✕</button>
      </header>
      <div className="sheet"><PageFrame handle={page} html={html} title={title} layout={layout} zoom={zoom} onTap={tapped} /></div>
      <footer>
        {target ? (
          <div role="group" aria-label="How to change it" className="how">
            <button type="button" aria-pressed={how === 'replace'} onClick={() => { setHow('replace'); setWish(target.words) }}>Type the new words</button>
            <button type="button" aria-pressed={how === 'change'} onClick={() => { setHow('change'); setWish('') }}>Say what to change</button>
          </div>
        ) : <p>{busy ? 'Making the change. New words take a few seconds, bigger changes up to a minute.' : message || (picture ? 'Say what to change and Aria makes the file again.' : 'Tap any words to change them, or say what you want.')}</p>}
        <form onSubmit={e => { e.preventDefault(); void send() }}>
          <textarea ref={field} rows={target ? 2 : 1} value={wish} disabled={busy} onChange={e => setWish(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }}
            aria-label={swap ? 'New words' : 'What to change'} placeholder={swap ? '' : target ? 'e.g. make this bigger' : 'e.g. bigger prices'} />
          <button type="submit" className="go" disabled={busy || !wish.trim() || same}>{busy ? 'Changing…' : 'Change'}</button>
        </form>
        {target && <div className="acts"><button type="button" onClick={clear}>Cancel</button>{message && <p role="alert">{message}</p>}</div>}
      </footer>
    </div>, document.body)
}

const CSS = `.aria-docpane{position:fixed;inset:0;z-index:10050;display:flex;flex-direction:column;background:var(--ax-c-panel,#fff);color:var(--ax-c-ink,#101828);font-family:Inter,system-ui,sans-serif;font-size:14px}
@media(min-width:1000px){.aria-docpane{left:50%;border-left:1px solid var(--ax-c-line,rgba(16,24,40,.14));box-shadow:-12px 0 32px rgba(16,24,40,.10)}}
.aria-docpane header{display:flex;align-items:center;gap:0;padding:6px 4px 6px 16px;border-bottom:1px solid var(--ax-c-line,rgba(16,24,40,.1))}
.aria-docpane header b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aria-docpane button{min-width:44px;min-height:44px;padding:0 14px;border-radius:12px;border:1px solid transparent;background:transparent;color:inherit;font:inherit;cursor:pointer}.aria-docpane header button{padding:0 6px;font-size:17px}
.aria-docpane .sheet{flex:1;min-height:0}
.aria-docpane footer{padding:10px 16px calc(12px + env(safe-area-inset-bottom));border-top:1px solid var(--ax-c-line,rgba(16,24,40,.1))}
.aria-docpane footer p{margin:0 0 8px;color:var(--ax-c-muted,#475467);line-height:1.5}
.aria-docpane footer form{display:flex;gap:8px;align-items:flex-end}
.aria-docpane .how{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px}.aria-docpane .how button{border-color:var(--ax-c-line,rgba(16,24,40,.14))}.aria-docpane .how button[aria-pressed=true]{background:var(--ax-c-soft,#EAF1EC);border-color:#2D5240;font-weight:600}
.aria-docpane textarea{flex:1;min-width:0;box-sizing:border-box;font:inherit;font-size:16px;line-height:1.4;padding:10px 12px;border-radius:12px;border:1px solid var(--ax-c-line,rgba(16,24,40,.2));background:var(--ax-c-panel,#fff);color:inherit;resize:none}
.aria-docpane .acts{display:flex;align-items:center;gap:8px;margin-top:4px}.aria-docpane .acts p{margin:0}.aria-docpane .go{background:#2D5240;color:#fff}.aria-docpane button:disabled{opacity:.45;cursor:default}`
