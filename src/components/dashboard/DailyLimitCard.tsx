'use client'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { useCallback, useEffect, useState } from 'react'
import { readLimit, spentWords } from '@/lib/aria/daily-limit'

/** FEAT-186 (P5) — the owner's daily limit on what Aria's AI may cost. Read with today's cost beside it. */
const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 12, padding: '16px 18px', margin: '18px 0' }
const small: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '0 0 10px' }
const button = (primary: boolean): React.CSSProperties => ({ minHeight: 44, padding: '0 16px', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: 'pointer', border: '1px solid ' + (primary ? '#2D5240' : 'var(--divider)'), background: primary ? '#2D5240' : 'transparent', color: primary ? '#fff' : 'var(--text-primary)' })

export function DailyLimitCard() {
  const [cap, setCap] = useState<number | null | undefined>(undefined)
  const [spent, setSpent] = useState<number | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [typed, setTyped] = useState('')
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const read = useReader()
  const load = useCallback(async () => {
    setNote(null)
    try {
      const [s, t] = await Promise.all([
        read<{ readable?: boolean; daily_cap_cents?: number | null; can_edit?: boolean }>('/api/aria/capabilities', { quiet: true, fresh: true }).catch(() => null),
        read<{ today_exact_cents?: number }>('/api/aria/spend', { quiet: true, fresh: true }).catch(() => null),
      ])
      if (!s || s.readable === false) throw new Error('Your daily limit could not be read.')
      setCap(s.daily_cap_cents ?? null); setCanEdit(s.can_edit === true); setTyped(s.daily_cap_cents ? (s.daily_cap_cents / 100).toFixed(2) : '')
      setSpent(typeof t?.today_exact_cents === 'number' ? t.today_exact_cents : null)
    } catch (e) { setNote({ text: (e as Error).message, bad: true }) }
  }, [read])
  useEffect(() => { void load() }, [load])

  async function save(cents: number | null) {
    setBusy(true); setNote(null)
    try {
      const r = await saveFetch('/api/aria/capabilities', { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ daily_cap_cents: cents }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Your change was not saved. Try again.')
      setCap(j.daily_cap_cents); setTyped(j.daily_cap_cents ? (j.daily_cap_cents / 100).toFixed(2) : '')
      setNote({ text: j.daily_cap_cents ? 'Saved. Aria stops at US$' + (j.daily_cap_cents / 100).toFixed(2) + ' a day.' : 'Limit removed. Your plan’s own limit still applies.', bad: false })
    } catch (e) { setNote({ text: (e as Error).message, bad: true }) } finally { setBusy(false) }
  }
  function submit() {
    const v = readLimit(typed)
    if ('error' in v) setNote({ text: v.error, bad: true }); else void save(v.cents)
  }

  return (
    <section style={card} aria-labelledby="daily-limit-h">
      <h2 id="daily-limit-h" style={{ fontSize: 15, fontWeight: 700, margin: '0 0 6px', color: 'var(--text-primary)' }}>Your daily limit</h2>
      <p style={small}>When a day’s AI cost reaches this, Aria stops answering new questions, web searches and research until midnight. Your till, bookings and morning brief keep running.</p>
      {cap !== undefined && <p style={{ ...small, color: 'var(--text-primary)' }}>Today so far: <b>{spentWords(spent)}</b>. {cap ? 'Your limit: US$' + (cap / 100).toFixed(2) + '.' : 'No limit set.'}</p>}
      {cap !== undefined && canEdit && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <label htmlFor="daily-limit" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>US$</label>
          <input id="daily-limit" inputMode="decimal" value={typed} placeholder="1.50" onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') submit() }}
            style={{ width: 96, minHeight: 44, boxSizing: 'border-box', padding: '0 12px', borderRadius: 10, border: '1px solid var(--divider)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 16 }} />
          <button type="button" disabled={busy} style={button(true)} onClick={submit}>{busy ? 'Saving…' : 'Save limit'}</button>
          {cap ? <button type="button" disabled={busy} style={button(false)} onClick={() => void save(null)}>Remove limit</button> : null}
        </div>
      )}
      {cap !== undefined && !canEdit && <p style={small}>Only the owner can change this.</p>}
      {note && <p role={note.bad ? 'alert' : 'status'} style={{ ...small, margin: '10px 0 0', color: note.bad ? '#F87171' : 'var(--text-primary)' }}>{note.text} {cap === undefined && <button type="button" style={button(false)} onClick={() => void load()}>Try again</button>}</p>}
    </section>
  )
}
