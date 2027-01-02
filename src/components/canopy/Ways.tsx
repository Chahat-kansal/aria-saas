'use client'
/** CANOPY-AIR-4 — the ways of working, once: one switch in the top bar. What does not fit beside each other waits under the last button, so the owner's own are always there. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Way } from '@/lib/canopy/ways'
import { fitWays, segment } from '@/lib/canopy/ways'
import { Sketch } from './Home'

export interface WaysProps { ways: Way[]; using: string | null; /** Two or more windows are open, in places that are not a way yet. */ canKeep: boolean; naming: string | null; setNaming: (n: string | null) => void; onWay: (w: Way) => void; onKeep: (name: string) => void; onForget: (id: string) => void }
export default function Ways({ ways, using, canKeep, naming, setNaming, onWay, onKeep, onForget }: WaysProps) {
  const box = useRef<HTMLDivElement>(null), [room, setRoom] = useState(0), [open, setOpen] = useState(false)
  // The switch stays in the middle, so the room it has is what the wider of its two neighbours leaves.
  useLayoutEffect(() => {
    const e = box.current, bar = e?.parentElement; if (!e || !bar) return
    const look = () => { const rest = [...bar.children].filter(x => x !== e) as HTMLElement[]; setRoom(bar.clientWidth - 28 - (window.innerWidth < 720 ? rest.reduce((n, x) => n + x.offsetWidth, 0) : 2 * Math.max(...rest.map(x => x.offsetWidth)))) }
    look(); const o = new ResizeObserver(look); o.observe(bar); for (const x of bar.children) if (x !== e) o.observe(x)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    if (!open) return
    const out = (x: Event) => { if (!box.current?.contains(x.target as Node)) { setOpen(false); setNaming(null) } }, blur = () => setOpen(false)
    window.addEventListener('pointerdown', out); window.addEventListener('blur', blur) // a tap inside an app's own page takes the focus there
    return () => { window.removeEventListener('pointerdown', out); window.removeEventListener('blur', blur) }
  }, [open, setNaming])
  const mine = !!using?.startsWith('own:'), act = canKeep || mine, { shown, rest, beside } = fitWays(ways, room, act), at = shown.findIndex(w => w.id === using), hidden = rest.find(w => w.id === using), one = shown.length === 0
  const x = shown.slice(0, Math.max(0, at)).reduce((n, w) => n + segment(w.name), 0)
  const keepForm = <form className="air-name" onSubmit={e => { e.preventDefault(); onKeep(naming ?? ''); setOpen(false) }}><input autoFocus value={naming ?? ''} maxLength={24} placeholder="Name it" aria-label="Name this layout" onChange={e => setNaming(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null) } }} /><button disabled={!(naming ?? '').trim()}>Keep</button></form>
  const keep = naming === null ? <button className="air-keep" onClick={() => setNaming('')}>Keep this layout</button> : keepForm
  const forget = <button className="air-keep" onClick={() => { onForget(using!); setOpen(false) }}>Forget this layout</button>
  return <div ref={box} className="air-ways" onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}>
    <div className="air-switch" role="group" aria-label="Ways of working">
      {at >= 0 && <i className="air-beam" aria-hidden="true" style={{ left: x + 4, width: segment(ways.find(w => w.id === using)!.name) }} />}
      {shown.map(w => <button key={w.id} aria-pressed={using === w.id} title={w.say} style={{ width: segment(w.name) }} onClick={() => onWay(w)}>{w.name}</button>)}
      {(rest.length > 0 || (act && !beside)) && <button className={'air-more' + (hidden ? ' on' : '')} aria-expanded={open} aria-label={one ? 'Ways of working' : 'More layouts'} title={one ? 'Ways of working' : 'More layouts'} onClick={() => setOpen(o => !o)}>
        {one && <Sketch w={hidden ?? ways[0]} />}{(hidden || one) && <span>{hidden?.name ?? 'Layouts'}</span>}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 8l4 4 4-4" /></svg></button>}
    </div>
    {act && beside && (canKeep ? keep : forget)}
    {open && <div className="air-menu" role="group" aria-label="More layouts">
      {rest.map(w => <div key={w.id}><button aria-pressed={using === w.id} onClick={() => { onWay(w); setOpen(false) }}><Sketch w={w} /><span><b>{w.name}</b><small>{w.say}</small></span></button>
        {w.id.startsWith('own:') && <button className="air-x" aria-label={`Forget ${w.name}`} title="Forget" onClick={() => onForget(w.id)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>}</div>)}
      {act && !beside && (canKeep ? keep : forget)}</div>}
  </div>
}
