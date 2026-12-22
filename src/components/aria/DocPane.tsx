'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tapInstruction } from '@/lib/aria/tap-instruction'

/**
 * GAPS-1 (C1, C10, C11, Q4) — A DOCUMENT WITH ROOM TO WORK. Full screen on a phone, the right half beside the chat on
 * a computer. Tap any words in it, then type what they should say, or say what to change about them. Each change goes
 * through the document's own edit route, so it becomes a new version and the old one is one tap away.
 *
 * The frame has NO allow-scripts: nothing in the document can run. `allow-same-origin` is what lets THIS page see which
 * words were tapped, and is safe only for that reason. An interactive page (scripts on) never opens here.
 */
const BLOCK = 'h1,h2,h3,h4,h5,h6,p,li,td,th,blockquote,figcaption,button,a,span,div'

export default function DocPane({ title, html, busy, message, onEdit, onClose }: { title: string; html: string; busy: boolean; message: string; onEdit: (instruction: string) => Promise<boolean>; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const picked = useRef<HTMLElement | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [wish, setWish] = useState('')
  const [how, setHow] = useState<'replace' | 'change'>('replace')
  const field = useRef<HTMLTextAreaElement>(null)

  const clear = useCallback(() => { if (picked.current) picked.current.style.outline = ''; picked.current = null; setTarget(null); setWish('') }, [])
  /** Arrow keys and Page Up/Down move a slide or page at a time. */
  const move = useCallback((dir: 1 | -1) => {
    const d = frame.current?.contentDocument, w = frame.current?.contentWindow
    if (!d || !w) return
    const pages = [...d.querySelectorAll<HTMLElement>('.slide, section, .page')]
    const next = dir === 1 ? pages.find(p => p.getBoundingClientRect().top > w.innerHeight * 0.25) : [...pages].reverse().find(p => p.getBoundingClientRect().top < -8)
    if (next) next.scrollIntoView({ block: 'start' }); else w.scrollBy(0, dir * w.innerHeight * 0.85)
  }, [])
  const onKey = useCallback((e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null
    if (e.key === 'Escape') { onClose(); return }
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
    if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) { e.preventDefault(); move(1) }
    if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); move(-1) }
  }, [move, onClose])
  useEffect(() => { document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey) }, [onKey])
  useEffect(() => { clear() }, [html, clear])

  const ready = () => {
    const d = frame.current?.contentDocument
    if (!d) return
    d.addEventListener('keydown', onKey)
    d.addEventListener('click', e => {
      e.preventDefault()
      let el = (e.target as HTMLElement | null)?.closest<HTMLElement>(BLOCK) ?? null
      while (el && !(el.innerText ?? '').trim()) el = el.parentElement
      const words = (el?.innerText ?? '').trim()
      // A tap on empty space or a whole section is not a tap on words.
      if (!el || !words || words.length > 600) { clear(); return }
      if (picked.current) picked.current.style.outline = ''
      el.style.outline = '2px solid #2563EB'; picked.current = el
      setTarget(words); setWish(how === 'replace' ? words : ''); setTimeout(() => field.current?.focus(), 0)
    })
  }
  const send = async () => { if (target && wish.trim() && await onEdit(tapInstruction(target, how, wish))) clear() }

  return createPortal(
    <div className="aria-docpane" role="dialog" aria-label={title}>
      <style>{CSS}</style>
      <header><b>{title}</b><button type="button" aria-label="Previous page" onClick={() => move(-1)}>↑</button><button type="button" aria-label="Next page" onClick={() => move(1)}>↓</button><button type="button" aria-label="Close" onClick={onClose}>✕</button></header>
      <iframe ref={frame} title={title} srcDoc={html} sandbox="allow-same-origin" referrerPolicy="no-referrer" onLoad={ready} />
      <footer>
        {!target ? <p>{busy ? 'Making the change. This can take up to a minute.' : message || 'Tap any words to change them.'}</p> : (
          <>
            <div role="group" aria-label="How to change it" className="how">
              <button type="button" aria-pressed={how === 'replace'} onClick={() => { setHow('replace'); setWish(target) }}>Type the new words</button>
              <button type="button" aria-pressed={how === 'change'} onClick={() => { setHow('change'); setWish('') }}>Say what to change</button>
            </div>
            <textarea ref={field} rows={2} value={wish} onChange={e => setWish(e.target.value)} aria-label={how === 'replace' ? 'New words' : 'What to change'} placeholder={how === 'replace' ? '' : 'Make this bigger, and say it more simply'} />
            <div className="acts"><button type="button" onClick={clear}>Cancel</button><button type="button" className="go" disabled={busy || !wish.trim() || (how === 'replace' && wish.trim() === target)} onClick={() => void send()}>{busy ? 'Changing…' : 'Change'}</button></div>
            {message && <p>{message}</p>}
          </>
        )}
      </footer>
    </div>, document.body)
}

const CSS = `.aria-docpane{position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;background:var(--ax-c-panel,#fff);color:var(--ax-c-ink,#101828);font-family:Inter,system-ui,sans-serif;font-size:14px}
@media(min-width:1000px){.aria-docpane{left:50%;border-left:1px solid var(--ax-c-line,rgba(16,24,40,.14));box-shadow:-12px 0 32px rgba(16,24,40,.10)}}
.aria-docpane header{display:flex;align-items:center;gap:4px;padding:6px 8px 6px 16px;border-bottom:1px solid var(--ax-c-line,rgba(16,24,40,.1))}
.aria-docpane header b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aria-docpane button{min-width:44px;min-height:44px;padding:0 14px;border-radius:12px;border:1px solid transparent;background:transparent;color:inherit;font:inherit;cursor:pointer}
.aria-docpane iframe{flex:1;width:100%;min-height:0;border:0;background:#FBFAF6}
.aria-docpane footer{padding:10px 16px calc(12px + env(safe-area-inset-bottom));border-top:1px solid var(--ax-c-line,rgba(16,24,40,.1))}
.aria-docpane footer p{margin:4px 0;color:var(--ax-c-muted,#475467);line-height:1.5}
.aria-docpane .how{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px}.aria-docpane .how button{border-color:var(--ax-c-line,rgba(16,24,40,.14))}.aria-docpane .how button[aria-pressed=true]{background:var(--ax-c-soft,#EAF1EC);border-color:#2D5240;font-weight:600}
.aria-docpane textarea{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:10px 12px;border-radius:12px;border:1px solid var(--ax-c-line,rgba(16,24,40,.2));background:var(--ax-c-panel,#fff);color:inherit;resize:vertical}
.aria-docpane .acts{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}.aria-docpane .go{background:#2D5240;color:#fff}.aria-docpane button:disabled{opacity:.45;cursor:default}`
