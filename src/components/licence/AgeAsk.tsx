'use client'
/**
 * M222 — asked before an order with 18+ goods is placed. The order route says when it is needed (`age_needed`), so every page
 * customers order from asks the same way. The date stays in this box: it is sent with the order, checked, and forgotten.
 */
import { ID_LINE } from '@/lib/licence/age'

export interface AgeNeeded { items: string[] }
/** Reads the order route's answer. */
export const ageNeeded = (d: unknown): AgeNeeded | null => { const n = (d as { age_needed?: unknown } | null)?.age_needed; return Array.isArray(n) && n.length ? { items: n.map(String) } : null }
export function AgeAsk({ need, value, onChange, delivery }: { need: AgeNeeded; value: string; onChange: (v: string) => void; delivery: boolean }) {
  return (
    <section aria-label="Your age" style={{ border: '2px solid #b45309', borderRadius: 14, padding: '14px 16px', margin: '0 0 14px', background: '#fff', color: '#15201a', fontSize: 15, lineHeight: 1.5 }}>
      <p style={{ margin: 0, fontWeight: 700 }}>You must be 18 or over to order: {need.items.join(', ')}</p>
      <label style={{ display: 'block', margin: '10px 0 0' }}>Your date of birth
        <input type="date" autoComplete="bday" value={value} onChange={e => onChange(e.target.value)} style={{ display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 50, marginTop: 6, padding: '10px 12px', borderRadius: 12, border: '1.5px solid #9aa39d', background: '#fff', color: '#15201a', fontSize: 16, fontFamily: 'inherit' }} />
      </label>
      <p style={{ margin: '10px 0 0' }}><b>{ID_LINE[delivery ? 'delivery' : 'pickup']}</b> By ordering you say that you, or the adult who takes it, are 18 or over and will show ID. We check the date and do not keep it.</p>
    </section>
  )
}
