'use client'
import type { PaidBy } from '@/lib/pos/gift-card-money'

/** POS-1 — how the customer paid for a gift card. Asked every time: a drawer that is out by $50 starts here. */
const CHOICES: Array<[PaidBy, string]> = [['cash', 'Cash'], ['card', 'Card'], ['none', 'No payment']]
export default function PaidByPicker({ value, onChange, dark = false }: { value: PaidBy | null; onChange: (v: PaidBy) => void; dark?: boolean }) {
  return (
    <div role="group" aria-label="How did they pay?">
      <div style={{ fontSize: 13, marginBottom: 6, color: dark ? 'rgba(255,255,255,0.7)' : 'var(--text-secondary)' }}>How did they pay?</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {CHOICES.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
            style={{ minHeight: 44, padding: '0 16px', borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', border: `1px solid ${value === k ? '#7FB897' : dark ? 'rgba(255,255,255,0.2)' : '#D9D9D9'}`, background: value === k ? '#2D5240' : 'transparent', color: value === k || dark ? '#fff' : 'var(--text-primary)' }}>{label}</button>
        ))}
      </div>
      <div style={{ fontSize: 12, marginTop: 6, color: dark ? 'rgba(255,255,255,0.6)' : 'var(--text-secondary)' }}>
        {value === 'cash' ? 'Counted in the register as cash put in.' : value === 'card' ? 'Take it on your card machine.' : value === 'none' ? 'A gift from the shop.' : 'It counts as a sale when the card is spent.'}
      </div>
    </div>
  )
}
