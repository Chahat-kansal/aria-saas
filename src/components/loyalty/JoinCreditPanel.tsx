'use client'
// STEAL-1 P1 — new members by who signed them up. Alphabetical, no ranks, no colours for "best".
import { useCallback, useEffect, useState } from 'react'
import type { JoinCounts, JoinReport } from '@/lib/loyalty/join-credit'

const muted = 'var(--text-secondary, #A8B5A8)'
const box: React.CSSProperties = { background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))', borderRadius: 12, padding: 16, color: 'var(--text-primary, #E8EDE7)' }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 8, border: '1px solid var(--team-line, rgba(127,184,151,0.35))', background: 'transparent', color: 'var(--team-accent, #7FB897)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }

const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many)
export function countsLine(c: JoinCounts): string {
  if (c.joined === 0) return 'No new members'
  if (c.came_back === 0) return plural(c.joined, 'new member', 'new members') + '. None back on a later day yet'
  return plural(c.joined, 'new member', 'new members') + '. ' + c.came_back + ' came back on a later day, with '
    + plural(c.later_purchases, 'purchase', 'purchases') + ' between them'
}

function Row({ label, counts, note }: { label: string; counts: JoinCounts; note?: string }) {
  return (
    <li style={{ padding: '10px 0', borderTop: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
      <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{label}</p>
      <p style={{ margin: '2px 0 0', fontSize: 13, color: muted, lineHeight: 1.45 }}>{countsLine(counts)}</p>
      {note && <p style={{ margin: '2px 0 0', fontSize: 12, color: muted }}>{note}</p>}
    </li>
  )
}

/** `staffMemberId` narrows the panel to one person (the staff profile page). */
export function JoinCreditPanel({ staffMemberId }: { staffMemberId?: string }) {
  const [state, setState] = useState<{ enabled: boolean; report: JoinReport | null } | null>(null)
  const [error, setError] = useState('')
  const [days, setDays] = useState(90)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const r = await fetch('/api/loyalty/join-credit?days=' + days)
      if (!r.ok) throw new Error()
      setState(await r.json())
    } catch { setError('Could not load who signed members up. Please try again.') }
  }, [days])
  useEffect(() => { void load() }, [load])

  async function turn(on: boolean) {
    setSaving(true); setError('')
    const r = await fetch('/api/loyalty/extras', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ join_credit: on }) }).catch(() => null)
    setSaving(false)
    if (!r?.ok) { setError('That change did not save. Please try again.'); return }
    await load()
  }

  const rep = state?.report ?? null
  if (staffMemberId) {
    if (!rep) return null
    const mine = rep.staff.find(s => s.key === 'staff_member:' + staffMemberId)
    return (
      <div style={box}>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Members signed up, last {days} days</p>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: muted }}>{mine ? countsLine(mine) : 'None recorded under this person'}</p>
      </div>
    )
  }

  return (
    <section style={box} aria-label="Who signed members up">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Who signed members up</h2>
        {state?.enabled && (
          <select aria-label="Period" value={days} onChange={e => setDays(Number(e.target.value))}
            style={{ minHeight: 44, borderRadius: 8, padding: '0 10px', background: 'var(--bg-surface, #0E1812)', color: 'inherit', border: '1px solid rgba(127,184,151,0.2)', fontFamily: 'inherit', fontSize: 13 }}>
            <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last 12 months</option>
          </select>
        )}
      </div>
      {error && <p role="alert" style={{ fontSize: 13, color: 'var(--team-bad, #ef4444)', margin: '10px 0 0' }}>{error}</p>}
      {!state && !error && <p style={{ fontSize: 13, color: muted, margin: '10px 0 0' }}>Loading…</p>}
      {state && !state.enabled && (
        <div>
          <p style={{ fontSize: 13, color: muted, lineHeight: 1.5 }}>This is off. New members are saved without a note of who signed them up.</p>
          <button type="button" style={btn} disabled={saving} onClick={() => void turn(true)}>Turn on</button>
        </div>
      )}
      {rep && (
        <>
          <p style={{ fontSize: 13, color: muted, lineHeight: 1.5, margin: '6px 0 10px' }}>
            Taken from the person signed in at the till. If nobody was signed in and only one person was clocked in, it goes to them. Otherwise it is left unnamed.
          </p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {rep.staff.map(s => <Row key={s.key} label={s.name} counts={s} note={s.from_shift > 0 ? s.from_shift + ' from being the only person clocked in' : undefined} />)}
            {rep.owner.joined > 0 && <Row label="Owner login" counts={rep.owner} />}
            {rep.not_named.joined > 0 && <Row label="Joined in venue, person not known" counts={rep.not_named} />}
            {rep.on_their_own.joined > 0 && <Row label="Joined online by themselves" counts={rep.on_their_own} />}
            {rep.no_record.joined > 0 && <Row label="No record" counts={rep.no_record} note="Imported, or added while this was not being recorded" />}
          </ul>
          {rep.staff.length + rep.owner.joined + rep.not_named.joined + rep.on_their_own.joined + rep.no_record.joined === 0 && (
            <p style={{ fontSize: 13, color: muted }}>No new members in this period.</p>
          )}
          <button type="button" style={{ ...btn, marginTop: 12 }} disabled={saving} onClick={() => void turn(false)}>Turn off</button>
        </>
      )}
    </section>
  )
}
