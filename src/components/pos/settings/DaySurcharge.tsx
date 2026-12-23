'use client'
/** POS-2 — weekend and public-holiday surcharge: one switch and one percentage per day, and the words for the menu. */
import { useEffect, useState } from 'react'
import type { DayKind, DayRules } from '@/lib/pos/day-surcharge'

const DAYS: Array<{ id: DayKind; label: string }> = [{ id: 'saturday', label: 'Saturday' }, { id: 'sunday', label: 'Sunday' }, { id: 'public_holiday', label: 'Public holidays' }]
const btn: React.CSSProperties = { minHeight: 44, padding: '8px 16px', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
const main: React.CSSProperties = { ...btn, border: 'none', background: '#2D5240', color: '#fff' }
interface Answer { rules: DayRules; notice: string | null; holidays: { state: string | null; until: string | null }; error?: string }

export default function DaySurcharge() {
  const [saved, setSaved] = useState<Answer | null>(null), [form, setForm] = useState<Record<DayKind, { on: boolean; pct: string }> | null>(null)
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null)
  const shown = (d: Answer) => Object.fromEntries(DAYS.map(x => [x.id, { on: d.rules[x.id] != null, pct: d.rules[x.id] != null ? String(d.rules[x.id]) : '' }])) as Record<DayKind, { on: boolean; pct: string }>
  const take = (d: Answer) => { setSaved(d); setForm(shown(d)) }
  // A second answer that comes late must not undo what the owner has already changed on screen.
  useEffect(() => { fetch('/api/pos/day-surcharge', { cache: 'no-store' }).then(async r => { const d = await r.json(); if (r.ok) { setSaved(now => now ?? d); setForm(now => now ?? shown(d)) } else setSaid({ text: d.error ?? 'This could not be read.', bad: true }) }).catch(() => setSaid({ text: 'No connection.', bad: true })) }, [])

  async function save() {
    if (!form) return
    const blank = DAYS.find(d => form[d.id].on && !(Number(form[d.id].pct) > 0))
    if (blank) { setSaid({ text: `Enter a percentage for ${blank.label}, or turn it off.`, bad: true }); return }
    setBusy(true); setSaid(null)
    const r = await fetch('/api/pos/day-surcharge', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(DAYS.map(d => [d.id, form[d.id].on ? Number(form[d.id].pct) : null]))) }).catch(() => null)
    const d = await r?.json().catch(() => null)
    setBusy(false)
    if (r?.ok && d?.rules) { take(d); setSaid({ text: 'Saved. A till that is open picks it up when it is reloaded.' }) } else setSaid({ text: d?.error ?? 'This was not saved. Try again.', bad: true })
  }
  return (
    <section style={{ background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 14, padding: 16, marginBottom: 24 }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 4px' }}>Weekend and public holiday surcharge</h2>
      <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 12px' }}>Off until you turn a day on. It is added to every sale on the till that day, however the customer pays, as its own line on the bill and receipt.</p>
      {form && DAYS.map(d => (
        <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--divider)' }}>
          <span style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>{d.label}</span>
          {form[d.id].on && <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 15 }}><input inputMode="decimal" aria-label={`${d.label} percentage`} value={form[d.id].pct} placeholder="10" onChange={e => setForm({ ...form, [d.id]: { on: true, pct: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) } })} style={{ width: 72, minHeight: 44, boxSizing: 'border-box', fontSize: 16, textAlign: 'right', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'var(--bg-base)', color: 'var(--text-primary)', padding: '0 10px' }} />%</label>}
          <button type="button" role="switch" aria-checked={form[d.id].on} aria-label={`${d.label} surcharge`} style={{ ...(form[d.id].on ? main : btn), minWidth: 64 }} onClick={() => setForm({ ...form, [d.id]: { ...form[d.id], on: !form[d.id].on } })}>{form[d.id].on ? 'On' : 'Off'}</button>
        </div>
      ))}
      {form?.public_holiday.on && saved && (
        <p style={{ fontSize: 14, lineHeight: 1.5, margin: '4px 0 12px', color: saved.holidays.state ? 'var(--text-secondary)' : 'var(--text-primary)' }}>
          {saved.holidays.state ? `Uses the official ${saved.holidays.state} dates, known until ${new Date(saved.holidays.until + 'T12:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' })}. Part-day and regional holidays are not charged.`
            : <>Your state is not set, so public holidays will not be charged. <a href="/dashboard/settings/business" style={{ color: 'inherit', textDecoration: 'underline' }}>Set your state</a>.</>}
        </p>)}
      {said && <p role={said.bad ? 'alert' : 'status'} style={{ fontSize: 14, padding: 10, borderRadius: 10, margin: '4px 0 12px', background: said.bad ? '#5B1F1A' : '#2D5240', color: '#fff' }}>{said.text}</p>}
      <button type="button" style={{ ...main, opacity: form && !busy ? 1 : 0.6 }} disabled={!form || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
      {saved?.notice && (
        <div style={{ marginTop: 16, borderTop: '1px solid var(--divider)', paddingTop: 12 }}>
          <p style={{ fontSize: 14, margin: '0 0 6px' }}>Your menu must say this, at least as prominently as its most prominent price:</p>
          <p style={{ fontSize: 18, fontWeight: 700, margin: '0 0 8px' }}>{saved.notice}</p>
          <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 8px' }}>Your Aria menu page and menu PDF show it by themselves. Add it to any other printed menu or board. If you do not show prices, show it somewhere else customers will notice. (<a href="https://www.accc.gov.au/business/pricing/price-displays" target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>ACCC</a>)</p>
          <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 8px' }}>Online, QR and kiosk orders are not surcharged yet, only sales on the till.</p>
          <button type="button" style={btn} onClick={() => { void navigator.clipboard?.writeText(saved.notice!).then(() => setSaid({ text: 'Copied.' }), () => setSaid({ text: 'Could not copy. Select the words instead.', bad: true })) }}>Copy the words</button>
        </div>)}
    </section>
  )
}
