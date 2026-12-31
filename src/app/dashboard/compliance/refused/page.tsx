'use client'
/** M222 — every 18+ sale that was refused, at the till, online or at the door. To read, or to print for the regulator. */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import { venueDay, venueTime } from '@/lib/ui/venue-time'
import type { RefusalRow } from '@/lib/licence/age-store'
import s from './refused.module.css'

interface Answer { shop: string; tz: string | null; from: string; to: string; rows: RefusalRow[]; delivered: number }
const long = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

export default function RefusedPage() {
  const [span, setSpan] = useState({ from: '', to: '' })
  const { data: d, error: err } = useRead<Answer>(`/api/compliance/refusals?from=${span.from}&to=${span.to}`, { what: 'the refusal list' })
  // Only this page prints; the menu around it stays off the paper.
  useEffect(() => {
    const st = document.createElement('style')
    st.textContent = '@media print{body *{visibility:hidden}#refused-list,#refused-list *{visibility:visible}#refused-list{position:absolute;inset:0 auto auto 0;width:100%}}'
    document.head.appendChild(st)
    return () => st.remove()
  }, [])
  return (
    <main id="refused-list" className={s.page}>
      <h1>Refused 18+ sales</h1>
      {d && <p className={s.soft}>{d.shop}. {long(d.from)} to {long(d.to)}.</p>}
      <div className={s.bar}>
        <label>From<input type="date" value={span.from || d?.from || ''} max={span.to || d?.to} onChange={e => setSpan(x => ({ ...x, from: e.target.value }))} /></label>
        <label>To<input type="date" value={span.to || d?.to || ''} min={span.from || d?.from} onChange={e => setSpan(x => ({ ...x, to: e.target.value }))} /></label>
        <button type="button" disabled={!d} onClick={() => window.print()}>Print</button>
        <Link href="/dashboard/compliance">Back to compliance</Link>
      </div>
      {err && <p role="alert">{err}</p>}
      {!d && !err && <p className={s.soft}>Loading…</p>}
      {d && !err && (
        <>
          <p style={{ margin: 0 }}>{d.rows.length === 0 ? 'None refused' : `${d.rows.length} refused`}. {d.delivered} {d.delivered === 1 ? 'order' : 'orders'} with 18+ items delivered in the same time.</p>
          {d.rows.length > 0 && (
            <div className={s.scroll} style={{ overflowX: 'auto' }}><table>
              <thead><tr><th>When</th><th>Where</th><th>Why</th><th>Items</th><th>Order</th><th>Postcode</th></tr></thead>
              <tbody>{d.rows.map(r => (
                <tr key={r.id}>
                  <td>{venueDay(r.at, d.tz, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}, {venueTime(r.at, d.tz)}</td>
                  <td>{r.where}{r.by ? `, by ${r.by}` : ''}</td><td data-l="Why">{r.why}{r.note ? `. ${r.note}` : ''}</td><td data-l="Items">{r.items.join(', ')}</td><td data-l="Order">{r.order}</td><td data-l="Postcode">{r.postcode}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <p className={s.soft} style={{ marginTop: 18 }}>No names, birth dates or ID numbers are kept.</p>
        </>
      )}
    </main>
  )
}
