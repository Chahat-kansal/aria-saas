'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import { useEffect, useRef, useState } from 'react'
import CustomerPriceChoice, { type PriceChoice } from '@/components/pos/CustomerPriceChoice'
import { customerChange, saveProblem, type EditableCustomer } from '@/lib/pos/edit-customer'

/**
 * FEAT-186 — change a customer's name, phone or email. Both Edit buttons used to open an address with no page, so none
 * of these could be corrected from the till. Saves only what changed; a refused save keeps the form and says why.
 */

const field: React.CSSProperties = { width: '100%', minHeight: 46, boxSizing: 'border-box', padding: '0 12px', borderRadius: 10, border: '1px solid var(--border-default)', background: 'var(--bg-input, var(--bg-elevated))', color: 'var(--text-primary)', fontSize: 16, fontFamily: 'inherit', marginTop: 4 }
const label: React.CSSProperties = { display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 12 }
const button = (main: boolean): React.CSSProperties => ({ flex: 1, minHeight: 46, borderRadius: 10, fontSize: 15, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', border: '1px solid ' + (main ? '#2D5240' : 'var(--border-default)'), background: main ? '#2D5240' : 'transparent', color: main ? '#fff' : 'var(--text-primary)' })

export default function EditCustomer({ customer, onClose, onSaved }: { customer: EditableCustomer; onClose: () => void; onSaved: (c: { name?: string; phone?: string | null; email?: string | null }) => void }) {
  const [f, setF] = useState({ name: customer.name ?? '', phone: customer.phone ?? '', email: customer.email ?? '' })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [prices, setPrices] = useState<PriceChoice | null>(null) // null = not touched
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { first.current?.focus() }, [])

  async function save() {
    const c = customerChange(customer, f)
    if ('error' in c) { setNote(c.error); return }
    if (Object.keys(c.patch).length === 0 && !prices) { onClose(); return }
    setBusy(true); setNote(null)
    try {
      if (prices) {
        const p = await saveFetch('/api/pos/customer-prices', { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.id, ...prices }) })
        if (!p.ok) throw new Error(p.status === 503 ? 'No connection. Nothing was changed.' : String(((await p.json().catch(() => ({}))) as { error?: string }).error ?? 'The prices were not changed.'))
        setPrices(null)
        if (Object.keys(c.patch).length === 0) { onClose(); return }
      }
      const r = await saveFetch('/api/pos/customers/' + encodeURIComponent(customer.id), { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c.patch) })
      if (r.status === 503) throw new Error('No connection. Nothing was changed.')
      if (!r.ok) throw new Error(saveProblem(String(((await r.json().catch(() => ({}))) as { error?: string }).error ?? '')))
      onSaved(c.patch); onClose()
    } catch (e) { setNote(e instanceof TypeError ? 'No connection. Nothing was changed.' : (e as Error).message); setBusy(false) }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="edit-customer-h" onKeyDown={e => { if (e.key === 'Escape') onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <form onSubmit={e => { e.preventDefault(); void save() }} style={{ width: '100%', maxWidth: 480, maxHeight: '90dvh', overflowY: 'auto', background: 'var(--bg-surface)', borderRadius: '18px 18px 0 0', padding: '20px 18px calc(20px + env(safe-area-inset-bottom))', boxSizing: 'border-box' }}>
        <h2 id="edit-customer-h" style={{ fontSize: 18, fontWeight: 800, margin: '0 0 14px', color: 'var(--text-primary)' }}>Edit customer</h2>
        <label style={label}>Name<input ref={first} style={field} value={f.name} maxLength={120} autoComplete="off" onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label style={label}>Phone<input style={field} value={f.phone} inputMode="tel" maxLength={24} autoComplete="off" onChange={e => setF({ ...f, phone: e.target.value })} /></label>
        <label style={label}>Email<input style={field} value={f.email} type="email" maxLength={160} autoComplete="off" onChange={e => setF({ ...f, email: e.target.value })} /></label>
        <CustomerPriceChoice customerId={customer.id} value={prices} onChange={setPrices} field={field} label={label} />
        {note && <p role="alert" style={{ margin: '0 0 12px', fontSize: 14, color: '#F87171' }}>{note}</p>}
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" style={button(false)} onClick={onClose}>Cancel</button>
          <button type="submit" style={button(true)} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  )
}
