'use client'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'

/**
 * FREE-DESIGN-1 — a made page shown whole, at its real proportions, scaled to the space it has.
 *
 * Taps are read by OUR page, not by the document: the frame takes no pointer events, and the point tapped is looked up
 * inside it. Listeners put inside a script-less frame are never called in Safari, which is why tapping did nothing there.
 * The frame has no allow-scripts, so nothing in the document can run; `allow-same-origin` only lets this page read it.
 */
const BLOCK = 'h1,h2,h3,h4,h5,h6,p,li,td,th,blockquote,figcaption,button,a,span,b,strong,em,i,small,time,text,tspan,div'
export interface PageFrameHandle { move: (dir: 1 | -1) => void; clear: () => void; /** Show the new words on the page at once; call what it returns to take them off again. */ put: (text: string) => () => void }
/** The words tapped: as they read on screen, and as they are written in the page. */
export interface Tapped { shown: string; words: string; /** Which of the places reading these words, counted as src/lib/artifacts/design/typed.ts counts them. */ nth: number }
const squash = (s: string) => s.replace(/\s+/g, '')

const WIDTH: Record<string, number> = { deck: 1280, dashboard: 1123, poster: 1123, reel: 1080 }
export const pageWidth = (html: string, layout?: string | null) => Number(/data-page-w="(\d{3,4})"/.exec(html.slice(0, 4000))?.[1]) || WIDTH[layout ?? ''] || 794

export function PageFrame({ html, title, layout, zoom = 1, maxHeight, onTap, handle }: { html: string; title: string; layout?: string | null; zoom?: number; maxHeight?: number; onTap: (t: Tapped | null) => void; handle?: Ref<PageFrameHandle> }) {
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null), marked = useRef<HTMLElement | null>(null)
  const [room, setRoom] = useState(0), [tall, setTall] = useState(0)
  const w = pageWidth(html, layout), scale = room ? Math.min(room / w, 1.15) * zoom : 0

  useEffect(() => {
    const el = box.current
    if (!el) return
    const see = () => setRoom(el.clientWidth)
    see()
    if (typeof ResizeObserver === 'undefined') return
    const o = new ResizeObserver(see); o.observe(el)
    return () => o.disconnect()
  }, [])
  const measure = useCallback(() => { const d = frame.current?.contentDocument; const h = d ? Math.max(d.body?.scrollHeight ?? 0, d.body?.offsetHeight ?? 0) : 0; if (h > 40) setTall(Math.min(h, 60_000)) }, [])
  const clear = useCallback(() => { if (marked.current) marked.current.style.outline = ''; marked.current = null }, [])
  // The height stays until the new page is measured: letting it go sent the reader back to the top after every change.
  useEffect(() => { marked.current = null }, [html])
  useImperativeHandle(handle, () => ({
    clear,
    put: text => {
      const el = marked.current
      if (!el) return () => {}
      const was = [...el.childNodes]
      el.textContent = text
      return () => { el.replaceChildren(...was) }
    },
    move: dir => {
      const el = box.current, d = frame.current?.contentDocument
      if (!el || !d) return
      const tops = [...d.querySelectorAll<HTMLElement>('.slide, section, .page')].map(p => p.getBoundingClientRect().top * scale), at = el.scrollTop
      const next = dir === 1 ? tops.find(t => t > at + el.clientHeight * 0.25) : [...tops].reverse().find(t => t < at - 8)
      el.scrollTo({ top: next ?? at + dir * el.clientHeight * 0.85, behavior: 'smooth' })
    },
  }), [clear, scale])

  const tap = (e: React.MouseEvent<HTMLDivElement>) => {
    const d = frame.current?.contentDocument, r = frame.current?.getBoundingClientRect()
    clear()
    if (!d || !r || !scale) { onTap(null); return }
    let el = (d.elementFromPoint((e.clientX - r.left) / scale, (e.clientY - r.top) / scale) as HTMLElement | null)?.closest<HTMLElement>(BLOCK) ?? null
    while (el && el !== d.body && !(el.textContent ?? '').trim()) el = el.parentElement
    const words = (el?.textContent ?? '').replace(/\s+/g, ' ').trim(), shown = (el?.innerText ?? words).replace(/\s+/g, ' ').trim()
    // A tap on empty space or a whole section is not a tap on words.
    if (!el || el === d.body || !words || words.length > 600) { onTap(null); return }
    el.style.outline = '3px solid #2563EB'; marked.current = el
    const want = squash(words), spot = el
    const same = [...d.body.querySelectorAll<HTMLElement>('*')].filter(n => squash(n.textContent ?? '') === want)
    const nth = Math.max(0, same.filter(n => ![...n.children].some(c => squash(c.textContent ?? '') === want)).findIndex(n => spot.contains(n)))
    onTap({ shown: shown.toLowerCase() === words.toLowerCase() ? words : shown, words, nth })
  }

  return (
    <div ref={box} style={{ width: '100%', height: maxHeight ? undefined : '100%', maxHeight, overflow: maxHeight ? 'hidden' : 'auto', WebkitOverflowScrolling: 'touch', background: '#E7E9E4' }}>
      <div onClick={tap} style={{ position: 'relative', margin: '0 auto', cursor: 'pointer', width: scale ? w * scale : '100%', height: (tall || w * 1.41) * (scale || 0.5), overflow: 'hidden', background: '#fff' }}>
        <iframe ref={frame} title={title} srcDoc={html} sandbox="allow-same-origin" referrerPolicy="no-referrer" tabIndex={-1}
          onLoad={() => { measure(); setTimeout(measure, 900); setTimeout(measure, 3000) }}
          style={{ position: 'absolute', left: 0, top: 0, width: w, height: tall || w * 1.41, border: 0, pointerEvents: 'none', transform: 'scale(' + (scale || 0.5) + ')', transformOrigin: '0 0' }} />
      </div>
    </div>
  )
}
