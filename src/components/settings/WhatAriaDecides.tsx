'use client'
/** M16 — the owner's plain list: what Aria decides about people, what it only suggests, and what they decide. From lib/aria/decides.ts, with each switch as it is now. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { DECIDES, standing, WHO_WORDS, type Decides, type Now, type SwitchKey, type Who } from '@/lib/aria/decides'

const C = { card: 'var(--bg-surface, #fff)', text: 'var(--text-primary, #1C2620)', muted: 'var(--text-secondary, #5D6B63)', line: 'var(--divider, #E4E1D8)', accent: 'var(--team-accent, #2D5240)', warn: 'var(--team-warn, #8A5A00)' }
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1px solid var(--team-line, #A9ADA3)', backgroundColor: 'transparent', color: C.text, fontSize: 14.5, fontFamily: 'inherit', textDecoration: 'none', cursor: 'pointer' }
const SHOW = [['all', 'Everything'], ['aria', 'Aria decides'], ['you', 'You decide']] as const

export function WhatAriaDecides() {
  const [now, setNow] = useState<Partial<Record<SwitchKey, Now>> | null>(null), [failed, setFailed] = useState(false), [show, setShow] = useState<(typeof SHOW)[number][0]>('all')
  const read = useReader()
  const load = useCallback(async () => { try { setNow((await read<{ now: Record<SwitchKey, Now> }>('/api/aria/decides', { quiet: true })).now); setFailed(false) } catch { setFailed(true) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  // A switch that has not been read is "could not check", never "off".
  const at = (d: Decides) => standing(d, d.switch ? now?.[d.switch] ?? 'unknown' : undefined)
  const alone = DECIDES.filter(d => at(d).decides === 'aria').length, ready = now !== null || failed
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '16px 14px 48px', color: C.text, fontSize: 15, lineHeight: 1.5 }}>
      <Link href="/dashboard/settings/capabilities" style={{ ...btn, border: 'none', padding: 0, color: C.accent }}>Back to Aria capabilities</Link>
      <h1 style={{ fontSize: 24, fontWeight: 700, margin: '4px 0' }}>What Aria decides and what you decide</h1>
      <p style={{ color: C.muted, margin: '0 0 12px' }}>Every decision about a person that Aria makes or helps with, as it is set for your business now. {ready && !failed && <b style={{ color: C.text }}>Aria decides {alone} of {DECIDES.length} by itself.</b>}</p>
      {failed && <p role="alert" style={{ color: C.warn, margin: '0 0 12px' }}>Your switches could not be read, so some rows say “Could not check”. <button type="button" style={btn} onClick={() => void load()}>Try again</button></p>}
      {!ready ? <p aria-busy="true" style={{ color: C.muted }}>Reading your switches…</p> : <>
        <div role="group" aria-label="Show" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>{SHOW.map(([k, l]) => <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} style={{ ...btn, backgroundColor: show === k ? C.accent : 'transparent', color: show === k ? 'var(--team-on-accent, #fff)' : C.text }}>{l}</button>)}</div>
        {(Object.keys(WHO_WORDS) as Who[]).map(who => {
          const rows = DECIDES.filter(d => d.who === who && (show === 'all' || at(d).decides === show))
          return rows.length > 0 && <section key={who} aria-label={WHO_WORDS[who]} style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: '14px 16px 4px', marginTop: 14 }}>
            <h2 style={{ fontSize: 17, fontWeight: 700, margin: '0 0 6px' }}>{WHO_WORDS[who]}</h2>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{rows.map(d => { const s = at(d); return (
              <li key={d.id} data-testid="decides" data-id={d.id} data-decides={s.decides} style={{ padding: '12px 0', borderTop: '1px solid ' + C.line }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><h3 style={{ fontSize: 15.5, fontWeight: 700, margin: 0 }}>{d.what}</h3><span style={{ fontWeight: 600, color: s.decides === 'aria' ? C.accent : s.decides === 'unknown' ? C.warn : C.muted }}>{s.label}</span></div>
                <p style={{ margin: '4px 0 0' }}><b>Aria:</b> {d.aria}</p>
                <p style={{ margin: '4px 0 0' }}><b>You:</b> {d.you}</p>
                <p style={{ margin: '4px 0 0', color: C.muted }}>Uses {d.uses.join(', ')}.</p>
                {d.page && <Link href={d.page.href} style={{ ...btn, border: 'none', padding: 0, color: C.accent }}>Open {d.page.label}</Link>}
              </li>) })}</ul>
          </section>
        })}
        <p style={{ color: C.muted, marginTop: 16 }}>Aria never answers questions about allergens. This list is for you. It is not a privacy notice, and customers and staff do not see it.</p>
      </>}
    </main>
  )
}
