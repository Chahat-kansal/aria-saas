'use client'
import { useEffect, useState } from 'react'
import { paidByBalance, toShow, type UnsavedSale, type UnsavedSales } from '@/lib/pos/unsaved-sales'

/** TILL-FIX-1 P3 — stays on screen until every sale is saved. It cannot be dismissed. */
const METHOD: Record<string, string> = { card: 'Card', cash: 'Cash', split: 'Cash and card', gift_card: 'Gift card', direct_deposit: 'Direct deposit', preload: 'Store credit' }

/** POS-2 — only for a table or tab the server says is already paid, or partly paid, elsewhere. Kept in the audit log first. */
function GivenBack({ sale, done }: { sale: UnsavedSale; done: () => void }) {
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false)
  async function go() {
    setBusy(true); setFailed(false)
    const r = await fetch('/api/pos/open-bills', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'given_back', bill_id: sale.after.bill_id, amount: sale.after.total, method: sale.after.payment_method, ref: sale.ref }) }).catch(() => null)
    if (r?.ok) done(); else { setBusy(false); setFailed(true) }
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 12 }}>{failed ? 'That was not saved. Try again when the till is online.' : 'If you gave this money back to the customer:'}</span>
      <button type="button" disabled={busy} onClick={() => void go()} style={{ minHeight: 44, padding: '0 14px', borderRadius: 10, fontWeight: 700, fontSize: 13, border: '1px solid rgba(212,169,94,0.5)', background: 'transparent', color: '#F6E7CB' }}>Money given back, remove it</button>
    </div>
  )
}

export default function UnsavedSalesBar({ sales, businessId }: { sales: UnsavedSales; businessId: string | null }) {
  // Plain state, not useSyncExternalStore: that one renders on React's sync lane, ahead of the sale's own
  // updates (RUN-M22, P0). A bar about a late sale can wait its turn.
  const [all, setAll] = useState<UnsavedSale[]>(sales.all)
  const [open, setOpen] = useState(false)
  // Sales kept from before this page opened go out as soon as the till knows which business it is on.
  useEffect(() => {
    const off = sales.subscribe(() => setAll(sales.all()))
    sales.start()
    return () => { off(); sales.stop() }
  }, [sales])
  useEffect(() => { if (businessId) sales.tick() }, [sales, businessId])

  const shown = toShow(all)
  if (shown.length === 0) return null
  const unsaved = shown.filter(s => s.state !== 'saved').length
  const title = unsaved === 0 ? 'A sale still has a step to finish' : unsaved === 1 ? '1 sale not saved yet' : unsaved + ' sales not saved yet'
  const trying = shown.some(s => s.state === 'sending')
  const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }

  return (
    <div role="alert" data-added="till-fix-1"
      style={{ position: 'relative', zIndex: 60, flexShrink: 0, background: '#3A2A12', borderBottom: '1px solid #D4A95E', color: '#F6E7CB', fontFamily: "'Inter',system-ui,sans-serif", padding: '6px 12px', maxHeight: '55vh', overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700 }}>{title}</span>
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
          style={{ ...btn, border: '1px solid rgba(212,169,94,0.5)', background: 'transparent', color: '#F6E7CB' }}>{open ? 'Hide' : 'Details'}</button>
        <button type="button" onClick={() => sales.retryNow(true)} disabled={trying}
          style={{ ...btn, border: 'none', background: '#D4A95E', color: '#2A1D08', opacity: trying ? 0.6 : 1 }}>{trying ? 'Trying…' : 'Retry'}</button>
      </div>
      {open && (
        <div style={{ paddingBottom: 6 }}>
          <p style={{ fontSize: 12, margin: '4px 0 8px', lineHeight: 1.45 }}>
            Kept on this device. Do not ring it up again. Retrying only records the sale: it never charges a card.
          </p>
          {shown.map(s => {
            const other = !s.cannot && s.after.business_id !== null && businessId !== null && s.after.business_id !== businessId
            return (
              <div key={s.ref} style={{ borderTop: '1px solid rgba(212,169,94,0.25)', padding: '8px 0', fontSize: 13, lineHeight: 1.45 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontWeight: 600 }}>
                  <span>{s.sold_at ? new Date(s.sold_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Time unknown'}{s.cannot ? '' : <> · {s.after.item_count} item{s.after.item_count === 1 ? '' : 's'} · {METHOD[s.after.payment_method] ?? s.after.payment_method}{s.after.customer?.name ? ' · ' + s.after.customer.name : ''}</>}</span>
                  <span>{Number.isFinite(s.after.total) || !s.cannot ? `A$${(Number(s.after.total) || 0).toFixed(2)}` : 'Amount unknown'}</span>
                </div>
                <div style={{ color: s.state === 'refused' ? '#F2A29B' : '#E5CFA5' }}>
                  {other ? 'Rung up under another business. Switch back to it and it will be saved.'
                    : s.state === 'refused' ? 'Refused: ' + (s.reason ?? 'no reason given') + ' Fix that, then tap Retry.'
                      : s.state === 'sending' ? 'Trying again now…'
                        : (s.reason ?? 'Waiting.') + (s.state === 'waiting' && !s.cannot ? ' It keeps trying by itself.' : '')}
                </div>
                {!other && s.state === 'refused' && s.after.bill_id && <GivenBack sale={s} done={() => sales.givenBack(s.ref)} />}
                {!other && s.state === 'refused' && paidByBalance(s) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12 }}>Nothing was taken from it. If the customer paid another way:</span>
                    <button type="button" onClick={() => sales.payAnotherWay(s.ref, 'cash')} style={{ ...btn, border: '1px solid rgba(212,169,94,0.5)', background: 'transparent', color: '#F6E7CB' }}>Paid in cash</button>
                    <button type="button" onClick={() => sales.payAnotherWay(s.ref, 'card')} style={{ ...btn, border: '1px solid rgba(212,169,94,0.5)', background: 'transparent', color: '#F6E7CB' }}>Paid by card</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
