'use client'
/** ARIA-LIVE-1 — which character Aria is, and whether she stands on this computer's screen. The round Aria button works either way. */
import { useEffect, useState } from 'react'
import { ToggleSquash } from '@/components/motion/ToggleSquash'
import { CHARACTERS, DRESS_EVENT, DRESS_KEY, readDress, saveDress, type Dress } from '@/lib/aria-live/dress'
import { companionOn, COMPANION_EVENT, COMPANION_KEY, setCompanion } from '@/lib/aria-live/desk'

export default function AriaOnScreen() {
  const [on, set] = useState(true), [worn, wear] = useState<Dress>(() => readDress(null))
  useEffect(() => {
    try { set(companionOn(localStorage.getItem(COMPANION_KEY))); wear(readDress(localStorage.getItem(DRESS_KEY))) } catch { /* private window: the usual */ }
    const told = (e: Event) => set((e as CustomEvent<boolean>).detail), dressed = (e: Event) => wear((e as CustomEvent<Dress>).detail)
    window.addEventListener(COMPANION_EVENT, told); window.addEventListener(DRESS_EVENT, dressed)
    return () => { window.removeEventListener(COMPANION_EVENT, told); window.removeEventListener(DRESS_EVENT, dressed) }
  }, [])
  return <div style={{ marginTop: 26, maxWidth: 640 }}>
    <h3 id="aria-character" style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>Aria’s character</h3>
    <p style={{ margin: '4px 0 14px', fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary)' }}>Pick who she is on this device. They all do the same job.</p>
    <div role="group" aria-labelledby="aria-character" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 10 }}>
      {CHARACTERS.map(c => <button key={c.id} type="button" aria-pressed={worn.who === c.id} title={c.about} onClick={() => { const d: Dress = { ...worn, who: c.id, fur: c.fur }; wear(d); saveDress(d) }}
        style={{ padding: '8px 4px 10px', textAlign: 'center', cursor: 'pointer', borderRadius: 12, fontFamily: 'inherit', color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '2px solid ' + (worn.who === c.id ? 'var(--violet)' : 'transparent') }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/aria-live/${c.id}.webp`} alt="" width={80} height={80} loading="lazy" style={{ display: 'block', margin: '0 auto' }} />
        <span style={{ display: 'block', marginTop: 4, fontSize: 14, fontWeight: 600 }}>{c.name}</span>
      </button>)}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 22, maxWidth: 480 }}>
      <span style={{ flex: 1 }}><span id="aria-on-screen" style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>Aria on my screen</span><span style={{ display: 'block', fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary)' }}>She stands at the bottom of every page, works while you do, and tells you when something is done or needs you.</span></span>
      <ToggleSquash checked={on} onChange={setCompanion} labelledBy="aria-on-screen" />
    </div>
  </div>
}
