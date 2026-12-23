'use client'
/** POS-2 — an optional tip, on top of the bill. Nothing is chosen until someone chooses it. */
import { useCallback, useState } from 'react'
import { DEFAULT_TIPS, readTips, tipOf, type TipSettings } from '@/lib/pos/tips'

export type TipChoice = { percent: number } | { amount: number } | null
export function useTips() {
  const [settings, setSettings] = useState<TipSettings>(DEFAULT_TIPS), [choice, setChoice] = useState<TipChoice>(null)
  /** A shop with tips off sets nothing. */
  const take = useCallback((policies: unknown) => { const t = readTips(policies); if (t.on) setSettings(t) }, [])
  const clear = useCallback(() => setChoice(null), [])
  return { on: settings.on, percents: settings.percents, choice, setChoice, take, clear, of: (total: number, cash: boolean) => (settings.on ? tipOf(choice, total, cash) : 0) }
}
export type Tips = ReturnType<typeof useTips>

const btn = (on: boolean): React.CSSProperties => ({ flex: '1 1 72px', minHeight: 44, padding: '4px 8px', borderRadius: 10, border: on ? '2px solid #2D5240' : '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: on ? '#2D5240' : 'transparent', color: on ? '#fff' : 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' })
export default function TipPicker({ tips, total, cash }: { tips: Tips; total: number; cash: boolean }) {
  const [typing, setTyping] = useState<string | null>(null)
  if (!tips.on || !(total > 0)) return null
  const c = tips.choice, amount = tips.of(total, cash)
  return (
    <div data-added="pos-2" role="group" aria-label="Tip, optional" style={{ width: '100%', maxWidth: 420, margin: '0 auto', display: 'grid', gap: 8, color: 'var(--text-primary)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}><span>Tip (optional)</span><strong>{amount > 0 ? `A$${amount.toFixed(2)}` : 'None'}</strong></div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {tips.percents.map(p => { const on = !!c && 'percent' in c && c.percent === p; return <button key={p} type="button" aria-pressed={on} style={btn(on)} onClick={() => { setTyping(null); tips.setChoice(on ? null : { percent: p }) }}>{p}%<br /><span style={{ fontWeight: 400, fontSize: 13 }}>A${tipOf({ percent: p }, total, cash).toFixed(2)}</span></button> })}
        <button type="button" aria-pressed={typing !== null} style={btn(typing !== null)} onClick={() => { tips.setChoice(null); setTyping(typing === null ? '' : null) }}>Other</button>
        {c && <button type="button" style={btn(false)} onClick={() => { setTyping(null); tips.clear() }}>No tip</button>}
      </div>
      {typing !== null && <input inputMode="decimal" autoFocus aria-label="Tip amount" placeholder="0.00" value={typing} onChange={e => { const v = e.target.value.replace(/[^\d.]/g, '').slice(0, 7); setTyping(v); tips.setChoice(Number(v) > 0 ? { amount: Number(v) } : null) }} style={{ minHeight: 44, borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'var(--bg-base)', color: 'var(--text-primary)', padding: '8px 12px', fontSize: 16, fontFamily: 'inherit' }} />}
    </div>
  )
}
