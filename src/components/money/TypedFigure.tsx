'use client'
/** MS-MONEY — the two figures only the owner knows: what is in the bank, and what their card machine charges. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

export function TypedFigure({ businessId, field, label, unit, onSaved, ink = 'inherit', accent = '#7FB897' }: { businessId: string; field: 'cash' | 'card_fee_pct'; label: string; unit: string; onSaved: () => unknown; ink?: string; accent?: string }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null)
  const button = { minHeight: 44, background: 'none', border: 'none', color: accent, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: 0 } as const
  if (!open) return <button type="button" style={button} onClick={() => setOpen(true)}>{label}</button>
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const n = Number(text.replace(/[$,%\s]/g, ''))
    if (!text.trim() || !Number.isFinite(n) || (field === 'card_fee_pct' && (n < 0 || n > 10))) return setError(field === 'cash' ? 'Type an amount, such as 8500.' : 'Type a percentage from 0 to 10, such as 1.6.')
    setBusy(true); setError(null)
    try {
      const r = await saveFetch('/api/money/today', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, [field]: n }) })
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'That was not saved. Try again.')
      await onSaved(); setOpen(false); setText('')
    } catch (x) { setError((x as Error).message || 'That was not saved. Try again.') } finally { setBusy(false) }
  }
  return (
    <form onSubmit={save} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '6px 0', color: ink }}>
      <input autoFocus inputMode="decimal" aria-label={unit} value={text} onChange={e => setText(e.target.value)} style={{ width: 110, minHeight: 44, padding: '0 10px', fontSize: 16, borderRadius: 8, border: '1px solid rgba(127,127,127,0.45)', background: 'transparent', color: 'inherit', fontFamily: 'inherit' }} />
      <span style={{ fontSize: 13 }}>{unit}</span>
      <button type="submit" disabled={busy} style={button}>{busy ? 'Saving…' : 'Save'}</button>
      {error && <span role="alert" style={{ flexBasis: '100%', fontSize: 13, color: '#dc2626' }}>{error}</span>}
    </form>
  )
}
