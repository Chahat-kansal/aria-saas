'use client'
/** M122 — bills already confirmed on the Receipt scan page: what was on them, and whether a price moved since the bill before. */
import { useEffect, useState } from 'react'
import { formatAuDate } from '@/lib/date-au'
import type { KeptBill } from '@/lib/inventory/kept-bills'

const money = (n: number | null) => (n === null ? 'not read' : '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const DID = { stock: 'Stock added', new: 'Added as a new item', left: 'Left out', not_saved: 'Could not be saved' } as const
const dim = 'var(--text-secondary, rgba(255,255,255,0.55))', line = '1px solid rgba(255,255,255,0.07)'

export function KeptBills({ businessId }: { businessId: string }) {
  const [bills, setBills] = useState<KeptBill[] | null>(null), [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    fetch('/api/aria/receipt-scan/kept?business_id=' + encodeURIComponent(businessId)).then(async r => { if (!r.ok) throw new Error(); const d = await r.json() as { bills: KeptBill[] }; if (live) setBills(d.bills) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [businessId])
  if (failed) return <p style={{ marginTop: 24, fontSize: 14, color: dim }}>Your confirmed bills could not be read just now.</p>
  if (!bills?.length) return null
  return (
    <section style={{ marginTop: 24, background: '#13131a', border: line, borderRadius: 16, padding: '16px 18px' }} aria-label="Confirmed bills">
      <h2 style={{ fontSize: 16, fontWeight: 600, color: '#fff', margin: 0 }}>Bills you have confirmed</h2>
      {bills.map(b => {
        const moved = b.lines.filter(l => l.before && l.unit_price_aud !== null && Math.abs(l.before.price - l.unit_price_aud) >= 0.005).length
        return (
          <details key={b.id} style={{ borderTop: line, marginTop: 10, paddingTop: 4 }}>
            <summary style={{ cursor: 'pointer', minHeight: 44, padding: '10px 0', color: '#E8EDE7', fontSize: 14 }}>{b.supplier ?? 'Supplier not read'}{b.number ? `, ${b.number}` : ''}, {b.date ? formatAuDate(b.date) : 'no date'}, {money(b.total)}{moved ? `. ${moved} ${moved === 1 ? 'price' : 'prices'} changed` : ''}</summary>
            {b.lines.map((l, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderTop: line, padding: '9px 0', fontSize: 14, color: '#E8EDE7' }}>
                <div style={{ minWidth: 0 }}><div style={{ overflowWrap: 'anywhere' }}>{l.description}</div><div style={{ fontSize: 12, color: dim, marginTop: 2 }}>{DID[l.kept.did]}{l.before && l.unit_price_aud !== null ? `. ${money(l.before.price)} each on the bill before${l.before.on ? ', ' + formatAuDate(l.before.on) : ''}${l.before.supplier && l.before.supplier !== b.supplier ? ', ' + l.before.supplier : ''}` : ''}</div></div>
                <div style={{ textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{l.quantity ?? '?'} {l.unit ?? ''}<div style={{ fontSize: 12, color: dim }}>{l.unit_price_aud === null ? 'price not read' : money(l.unit_price_aud) + ' each'}</div></div>
              </div>
            ))}
          </details>
        )
      })}
    </section>
  )
}
