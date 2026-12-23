'use client'
import { useState } from 'react'
import { BUYER_FROM, buildInvoice, cartLines, type Seller } from '@/lib/pos/invoice'

/** POS-1 — from $1,000 a tax invoice must name the buyer, or give their ABN. Asked after the sale: it never holds one up. */
export default function BuyerDetails({ sale, seller, onSaved }: {
  sale: { id?: string; total_amount?: number; tax_amount?: number; customer_name?: string | null; customerSnapshot?: { name: string } | null; cartSnapshot?: Parameters<typeof cartLines>[0]; tax_free_lines?: number[] }
  seller?: Seller | null; onSaved: (name: string) => void
}) {
  const [who, setWho] = useState('')
  const [msg, setMsg] = useState('')
  if (!seller || !buildInvoice({ seller, sale, lines: cartLines(sale.cartSnapshot, sale.tax_free_lines), buyer: sale.customerSnapshot?.name }).needsBuyer) return null
  async function save() {
    if (!who.trim()) return
    if (!sale.id || sale.id.startsWith('TEMP-')) { setMsg('The sale is still being saved. Try again in a moment.'); return }
    setMsg('Saving…')
    try {
      const r = await fetch('/api/pos/sales-history/' + sale.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ field_changed: 'customer_name', new_value: who.trim(), reason: 'Buyer named on the tax invoice' }) })
      const d = await r.json().catch(() => ({}))
      if (r.ok) onSaved(who.trim()); else setMsg('Not saved. ' + (d.error ?? ''))
    } catch { setMsg('Not saved: no connection.') }
  }
  return (
    <div data-added="pos-1" style={{ width: 'min(380px, 92vw)', background: 'rgba(212,169,94,0.12)', border: '1px solid rgba(212,169,94,0.5)', borderRadius: 14, padding: '12px 14px' }}>
      <label htmlFor="buyer" style={{ display: 'block', fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.45, marginBottom: 8 }}>
        This sale is A${BUYER_FROM.toLocaleString('en-AU')} or more. If the customer needs a tax invoice, it must have their name or ABN.
      </label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input id="buyer" value={who} onChange={e => setWho(e.target.value)} maxLength={120} placeholder="Name or ABN" style={{ flex: 1, minWidth: 0, minHeight: 44, borderRadius: 10, border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)', padding: '0 12px', fontSize: 16, fontFamily: 'inherit' }} />
        <button type="button" onClick={save} style={{ minHeight: 44, padding: '0 16px', borderRadius: 10, border: 'none', background: '#D4A95E', color: '#2A1D08', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>Add</button>
      </div>
      {msg && <p role="status" style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '6px 0 0' }}>{msg}</p>}
    </div>
  )
}
