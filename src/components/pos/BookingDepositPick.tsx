'use client'
/** MS-BOOK (M198) — the deposits guests have paid and not used yet, to take one off this bill. A deposit has a code (BD-…) and is spent like a gift card: once, and only while the till can ask. */
import { useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
export interface Held { code: string; name: string; party: number; date: string; time: string | null; left_cents: number }
export default function BookingDepositPick({ chosen, onPick }: { chosen: string; onPick: (code: string, balance: number) => void }) {
  const [list, setList] = useState<Held[] | null>(null), [bad, setBad] = useState(false)
  useEffect(() => { saveFetch('/api/pos/booking-deposits', { inline: true }).then(async r => { if (!r.ok) throw new Error(); setList((await r.json()).deposits) }).catch(() => setBad(true)) }, [])
  if (bad) return <p data-added="ms-book" style={{ fontSize: 14, color: 'var(--text-secondary)', margin: 0 }}>Booking deposits could not be read. Check the connection.</p>
  if (!list?.length) return <p data-added="ms-book" style={{ fontSize: 14, color: 'var(--text-secondary)', margin: 0 }}>{list ? 'No unused booking deposits for today.' : 'Looking for booking deposits…'}</p>
  return (
    <div data-added="ms-book" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Booking deposits today</p>
      {list.map(d => (
        <button key={d.code} type="button" aria-pressed={chosen === d.code} onClick={() => onPick(d.code, d.left_cents / 100)}
          style={{ display: 'flex', justifyContent: 'space-between', gap: 10, minHeight: 48, padding: '8px 14px', borderRadius: 12, border: `1px solid ${chosen === d.code ? 'var(--violet)' : 'var(--border-default)'}`, background: 'var(--bg-surface)', color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: 15, textAlign: 'left', cursor: 'pointer' }}>
          <span>{d.name}, {d.party} {d.party === 1 ? 'person' : 'people'}{d.time ? `, ${d.time}` : ''}</span><b>A${(d.left_cents / 100).toFixed(2)}</b>
        </button>
      ))}
    </div>
  )
}
