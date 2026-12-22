'use client'
// STEAL-1 P3 — one optional extra on the details step. Starts unticked every time; the price is the
// product's price from the database; nothing is charged here and no claim is made about the item.
import { ACCENT, ACCENT_TEXT, FB, INK, INK_MUTED, glassCard } from './tokens'

export interface Extra { product_id: string; name: string; price: number }

export function ExtraOffer({ extra, checked, onChange }: { extra: Extra; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label style={{ ...glassCard, display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', marginBottom: 14, minHeight: 44, cursor: 'pointer', border: '1px solid ' + (checked ? INK : 'rgba(10,10,10,0.10)') }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ width: 22, height: 22, flexShrink: 0, accentColor: ACCENT_TEXT }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontFamily: FB, fontSize: 14, fontWeight: 700, color: INK, overflowWrap: 'anywhere' }}>Add {extra.name}</span>
        <span style={{ display: 'block', fontFamily: FB, fontSize: 12, color: INK_MUTED, marginTop: 2 }}>Optional. Pay at the venue.</span>
      </span>
      <span style={{ fontFamily: FB, fontSize: 14, fontWeight: 700, color: ACCENT_TEXT, background: ACCENT, borderRadius: 100, padding: '4px 10px', whiteSpace: 'nowrap' }}>A${extra.price.toFixed(2)}</span>
    </label>
  )
}
