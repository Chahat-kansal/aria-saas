'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { venueDay, venueTime, venueYmd } from '@/lib/ui/venue-time'
import type { Kind, Line, RecordType } from '@/lib/record-history/words'
import type { History } from '@/lib/record-history/read'

/**
 * MS-NOTICE (M53) — "History" on a record: what happened to it, who did it and when, why Aria suggested something and how that turned out.
 * Nothing is read until it is opened. It sits beside "Ask Aria about this" and is the same on every page.
 */
const GROUPS: Array<[string, Kind[]]> = [['All', []], ['Price and cost', ['price', 'cost']], ['Stock', ['stock']], ['Sales and orders', ['sale', 'order', 'money']], ['Messages', ['message']], ['Aria', ['approval']]]
const signedIn = () => { try { return (JSON.parse(localStorage.getItem('aria_pos_user') ?? 'null') as { id?: string } | null)?.id ?? '' } catch { return '' } }

export function RecordStrip({ type, id, label, till = false }: { type: RecordType; id: string; label: string; /** A till page: whoever is signed in on the till sees only what they may. */ till?: boolean }) {
  const [open, setOpen] = useState(false), button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={button} type="button" aria-haspopup="dialog" aria-label={'History of ' + label} data-record-history={type} onClick={() => setOpen(true)}
        style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1px solid var(--team-line, rgba(127,184,151,0.35))', background: 'none', color: 'var(--team-accent, #7FB897)', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap' }}>
        History
      </button>
      {open && createPortal(<Sheet type={type} id={id} label={label} who={till ? signedIn() : ''} onClose={() => { setOpen(false); button.current?.focus() }} />, document.body)}
    </>
  )
}

function Sheet({ type, id, label, who, onClose }: { type: RecordType; id: string; label: string; who: string; onClose: () => void }) {
  const tz = useBusiness()?.timezone, box = useRef<HTMLDivElement>(null), [only, setOnly] = useState('All'), [busy, setBusy] = useState(''), [said, setSaid] = useState('')
  const r = useRead<History>(`/api/records/history?type=${type}&id=${encodeURIComponent(id)}${who ? '&till_user=' + encodeURIComponent(who) : ''}`), h = r.data
  const shut = useRef(onClose); shut.current = onClose
  useEffect(() => {
    box.current?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); shut.current() }
      if (e.key !== 'Tab') return
      const all = [...(box.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])], at = all.indexOf(document.activeElement as HTMLElement)
      if (all.length && (e.shiftKey ? at <= 0 : at === all.length - 1)) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus() }
    }
    const was = document.body.style.overflow; document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', key, true); return () => { document.removeEventListener('keydown', key, true); document.body.style.overflow = was }
  }, [])
  const undo = async (l: Line) => {
    setBusy(l.id); setSaid('')
    const res = await saveFetch('/api/aria/ask/rollback', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ log_id: l.undo_id }) })
    const d = await res.json().catch(() => null) as { ok?: boolean; error?: string } | null
    setBusy(''); setSaid(d?.ok ? 'Undone. It is back as it was.' : d?.error ?? 'Not undone: the connection dropped. Try again.'); await r.reload()
  }
  const kinds = GROUPS.find(g => g[0] === only)![1], lines = (h?.lines ?? []).filter(l => !kinds.length || kinds.includes(l.kind)), chips = GROUPS.filter(([, k]) => !k.length || h?.lines.some(l => k.includes(l.kind)))
  const date = (iso: string) => venueDay(iso, tz, { day: 'numeric', month: 'short', year: 'numeric' }), days: Array<[string, Line[]]> = []
  for (const l of lines) { const d = venueYmd(l.at, tz); if (days.at(-1)?.[0] !== d) days.push([d, []]); days.at(-1)![1].push(l) }
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'flex-end' }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={'History of ' + label} tabIndex={-1} onClick={e => e.stopPropagation()}
        style={{ width: 'min(460px, 100vw)', height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--bg-elevated, #16211B)', color: 'var(--text-primary, #E8EDE7)', outline: 'none', fontFamily: 'inherit' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '14px 8px 8px 18px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>History</h2>
            <p style={{ ...dim, overflowWrap: 'anywhere' }}>{label}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ width: 44, height: 44, border: 'none', background: 'none', color: 'inherit', fontSize: 20, cursor: 'pointer' }}>×</button>
        </div>
        {chips.length > 2 && <div role="group" aria-label="Show" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '0 18px 10px' }}>
          {chips.map(([g]) => <button key={g} type="button" aria-pressed={only === g} onClick={() => setOnly(g)} style={{ minHeight: 44, padding: '0 12px', borderRadius: 10, border: '1px solid ' + (only === g ? 'var(--team-accent, #7FB897)' : line), background: 'none', color: 'inherit', fontSize: 13, fontWeight: only === g ? 700 : 500, fontFamily: 'inherit', cursor: 'pointer' }}>{g}</button>)}
        </div>}
        <div style={{ flex: 1, overflowY: 'auto', overscrollBehavior: 'contain', padding: '0 18px 28px', borderTop: '1px solid ' + line }}>
          {said && <p role="status" style={{ margin: '12px 0 0', fontSize: 14, lineHeight: 1.5 }}>{said}</p>}
          {r.loading && <p style={{ ...dim, paddingTop: 16 }}>Reading the history…</p>}
          {r.error && !h && <div role="alert" style={{ paddingTop: 16 }}><p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{r.error}</p><button type="button" onClick={() => void r.reload()} style={link}>Try again</button></div>}
          {h && !h.lines.length && <p style={{ ...dim, paddingTop: 16 }}>Nothing is recorded for this yet.</p>}
          {days.map(([d, ls]) => (
            <section key={d} aria-label={date(ls[0].at)}>
              <h3 style={{ margin: '18px 0 2px', fontSize: 13, fontWeight: 700 }}>{date(ls[0].at)}</h3>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {ls.map(l => (
                  <li key={l.id} style={{ padding: '10px 0', borderBottom: '1px solid ' + line }}>
                    <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, overflowWrap: 'anywhere', textDecoration: l.undone ? 'line-through' : 'none' }}>{l.what}</p>
                    {l.why && <p style={dim}>Why: {l.why}</p>}
                    {l.turned_out && <p style={dim}>How it went: {l.turned_out}</p>}
                    <p style={dim}>{[l.id.startsWith('sold:') ? 'Whole day' : venueTime(l.at, tz), l.who === null ? 'who did it was not recorded' : l.who, l.undone ? 'undone' : ''].filter(Boolean).join(' · ')}</p>
                    {l.undo_id && !l.undone && <button type="button" disabled={busy === l.id} onClick={() => void undo(l)} style={link}>{busy === l.id ? 'Undoing…' : l.undo_says}</button>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {h && only === 'All' && h.unread.length > 0 && <p role="alert" style={{ ...dim, paddingTop: 14 }}>Could not be read just now, so missing above: {h.unread.join(', ')}.</p>}
          {h && only === 'All' && h.since && (h.short.length
            ? <p style={{ ...dim, paddingTop: 14 }}>There is more than fits here. Shown back to: {h.short.map(x => `${x.what} ${date(x.back_to)}`).join(', ')}.</p>
            : !h.unread.length && <p style={{ ...dim, paddingTop: 14 }}>Nothing recorded before {date(h.since)}.</p>)}
        </div>
      </div>
    </div>
  )
}
const line = 'var(--divider, rgba(127,127,127,0.25))'
const dim = { margin: '2px 0 0', fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary, #A8B5A8)' } as const
const link = { minHeight: 44, padding: '0 4px', border: 'none', background: 'none', color: 'var(--team-accent, #7FB897)', fontSize: 14, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' } as const
