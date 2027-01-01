'use client'
import { useState } from 'react'
import Link from 'next/link'
import { ManagerPinModal } from '@/components/pos/ManagerPinModal'
import { openDrawerFor } from '@/components/pos/useTillHardware'

const REASONS = ['Change for a customer', 'Counting the cash', 'Putting money in', 'Taking money out', 'Checking a mistake']
/** M66 — the one way to open the drawer without a sale. The till and the close page both use it. */
export default function OpenDrawerDialog({ businessId, posUserId, mayOpen = true, sent, onClose }: { businessId: string | null; posUserId: string | null; mayOpen?: boolean; sent: () => void; onClose: () => void }) {
  const [reason, setReason] = useState(''), [pin, setPin] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null)
  async function go(managerToken: string | null) {
    setBusy(true); setSaid(null)
    const r = await openDrawerFor({ businessId, posUserId, reason: reason.trim(), managerToken, sent })
    setBusy(false)
    if (r.ok) onClose(); else setSaid(r.error ?? 'The drawer did not open.')
  }
  const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, fontFamily: 'inherit', cursor: 'pointer', border: '1px solid rgba(255,255,255,0.18)', background: 'transparent', color: '#E8EDE7' }
  if (pin) return <ManagerPinModal title="Open the drawer" message="Your login may not open the drawer. A manager can allow it once." onClose={() => setPin(false)} onSuccess={t => { setPin(false); void go(t) }} />
  return (
    <div data-added="m66" role="dialog" aria-label="Open drawer" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, fontFamily: "'Inter',system-ui,sans-serif" }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 380, maxHeight: '92vh', overflowY: 'auto', background: '#1A2620', color: '#E8EDE7', borderRadius: 16, padding: 20 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Open drawer</h2>
        <p style={{ margin: '6px 0 14px', fontSize: 13, lineHeight: 1.45, color: '#A8B5A8' }}>Say why. It is kept in the audit log with your name and the time.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {REASONS.map(r => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} style={{ ...btn, ...(reason === r ? { background: '#2D5240', borderColor: '#7FB897' } : {}) }}>{r}</button>)}
        </div>
        <label style={{ display: 'block', fontSize: 13, margin: '14px 0 6px' }} htmlFor="drawer-why">Reason</label>
        <input id="drawer-why" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} style={{ width: '100%', minHeight: 44, boxSizing: 'border-box', borderRadius: 10, border: '1px solid rgba(255,255,255,0.18)', background: '#0F1612', color: '#E8EDE7', padding: '0 12px', fontSize: 16, fontFamily: 'inherit' }} />
        {/^(Putting money in|Taking money out)$/.test(reason) && <p style={{ fontSize: 13, lineHeight: 1.45, color: '#E5CFA5', margin: '10px 0 0' }}>This only opens the drawer. Write the amount in <Link href="/pos/cash" style={{ color: 'inherit', textDecoration: 'underline' }}>Cash management</Link>, or the count will be out.</p>}
        {said && <p role="alert" style={{ fontSize: 13, lineHeight: 1.45, color: '#F2A29B', margin: '10px 0 0' }}>{said} You can open it with its key. <Link href="/pos/settings/hardware" style={{ color: 'inherit', textDecoration: 'underline' }}>Printer settings</Link></p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onClose} style={{ ...btn, flex: 1 }}>{said ? 'Close' : 'Cancel'}</button>
          <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => (mayOpen ? void go(null) : setPin(true))} style={{ ...btn, flex: 1, fontWeight: 700, background: '#2D5240', borderColor: '#2D5240', opacity: busy || reason.trim().length < 3 ? 0.5 : 1 }}>{busy ? 'Opening…' : said ? 'Try again' : 'Open drawer'}</button>
        </div>
      </div>
    </div>
  )
}
