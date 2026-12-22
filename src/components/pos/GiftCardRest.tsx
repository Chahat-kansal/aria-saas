'use client'
/** POS-1 — a gift card that does not cover the bill pays what it has; the rest is taken in cash or by card. */
export default function GiftCardRest({ onCard, restCash, restCard, busy, onPay }: {
  onCard: number; restCash: number; restCard: number; busy: boolean; onPay: (rest: 'cash' | 'card') => void
}) {
  const btn: React.CSSProperties = { flex: 1, minHeight: 56, borderRadius: 14, border: 'none', color: '#fff', fontFamily: 'inherit', fontSize: 14, fontWeight: 800, cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1 }
  return (
    <div data-added="pos-1" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, textAlign: 'center', lineHeight: 1.5 }}>
        A${onCard.toFixed(2)} comes off this code. Take the rest now:
      </p>
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" disabled={busy} onClick={() => onPay('cash')} style={{ ...btn, background: '#2D5240' }}>Cash · A${restCash.toFixed(2)}</button>
        <button type="button" disabled={busy} onClick={() => onPay('card')} style={{ ...btn, background: '#1F4E79' }}>Card · A${restCard.toFixed(2)}</button>
      </div>
    </div>
  )
}
