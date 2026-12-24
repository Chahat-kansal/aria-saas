'use client'
import { useEffect, useState } from 'react'
import { INK, SUBTEXT, BORDER, FONT_MONO } from '@/app/owner/theme'

// PARITY-14+15 P1 (N4, N5) — "Hand it to your phone". Aria drafts; the owner's OWN apps send/save.
//   · Late staff → opens Messages with a kind drafted text; the owner reads it and presses Send.
//   · Deliveries → opens the phone's Calendar with the delivery as an all-day event; owner taps Add.
// Nothing here sends or saves anything by itself.

interface Late { staff_member_id: string; name: string; shift_start_local: string; minutes_late: number; sms_href: string | null; message: string }
interface Meeting { application_id: string; kind: 'interview' | 'trial'; name: string; job: string; place: string; when: string }
interface Delivery { purchase_order_id: string; order_number: string | null; supplier: string; expected_date: string; total: number | null }

const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, padding: '0 14px', borderRadius: 999, background: INK, color: '#fff', textDecoration: 'none', fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap' }

export function PhoneActions({ businessId }: { businessId: string }) {
  const [data, setData] = useState<{ late_staff: Late[]; deliveries: Delivery[]; meetings?: Meeting[] } | null>(null)
  const [error, setError] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/owner/phone-actions?business_id=' + businessId)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setData).catch(() => setError(true))
  }, [businessId])

  if (error) return <div style={{ marginTop: 24, fontSize: 13, color: SUBTEXT }} role="status">Late staff and deliveries couldn’t be checked just now.</div>
  if (!data || (data.late_staff.length === 0 && data.deliveries.length === 0 && (data.meetings ?? []).length === 0)) return null

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ fontFamily: FONT_MONO, fontSize: 11, color: SUBTEXT, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 10 }}>Hand it to your phone</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {data.late_staff.map(l => (
          <div key={l.staff_member_id} style={{ border: '1px solid ' + BORDER, borderRadius: 12, padding: 14, background: '#fff' }}>
            <div style={{ fontWeight: 600, color: INK, fontSize: 14 }}>{l.name} hasn’t clocked in</div>
            <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 2 }}>Rostered {l.shift_start_local} · {l.minutes_late} min ago</div>
            <div style={{ fontSize: 13, color: INK, marginTop: 8, background: '#f4f4f4', borderRadius: 8, padding: 10, lineHeight: 1.4 }}>{l.message}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {l.sms_href
                ? <a href={l.sms_href} style={btn}>Text {l.name.split(' ')[0]}</a>
                : <span style={{ fontSize: 12, color: SUBTEXT, alignSelf: 'center' }}>No mobile on file — add one in Staff.</span>}
              <button style={{ ...btn, background: '#fff', color: INK, border: '1px solid ' + BORDER }}
                onClick={() => { navigator.clipboard?.writeText(l.message).then(() => setCopied(l.staff_member_id)).catch(() => undefined) }}>
                {copied === l.staff_member_id ? 'Copied' : 'Copy text'}
              </button>
            </div>
          </div>
        ))}
        {(data.meetings ?? []).map(m => (
          <div key={m.application_id} style={{ border: '1px solid ' + BORDER, borderRadius: 12, padding: 14, background: '#fff', display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, color: INK, fontSize: 14, overflowWrap: 'anywhere' }}>{m.kind === 'trial' ? 'Paid trial' : 'Interview'} with {m.name}</div>
              <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 2 }}>{m.when} · {m.job}{m.place ? ' · ' + m.place : ''}</div>
            </div>
            <a href={'/api/owner/calendar?business_id=' + businessId + '&app=' + encodeURIComponent(m.application_id)} style={btn}>Add to calendar</a>
          </div>
        ))}
        {data.deliveries.map(d => (
          <div key={d.purchase_order_id} style={{ border: '1px solid ' + BORDER, borderRadius: 12, padding: 14, background: '#fff', display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, color: INK, fontSize: 14 }}>{d.supplier} delivery</div>
              <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 2 }}>
                {new Date(d.expected_date + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}
                {d.order_number ? ' · ' + d.order_number : ''}{d.total !== null ? ' · $' + d.total.toFixed(2) : ''}
              </div>
            </div>
            <a href={'/api/owner/calendar?business_id=' + businessId + '&po=' + d.purchase_order_id} style={btn}>Add to calendar</a>
          </div>
        ))}
      </div>
    </div>
  )
}
