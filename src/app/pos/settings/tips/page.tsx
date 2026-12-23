'use client'
import { useEffect, useState } from 'react'

/** POS-2 — tips on the till, off until the owner turns them on. */
const btn: React.CSSProperties = { minHeight: 44, padding: '8px 16px', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
const main: React.CSSProperties = { ...btn, border: 'none', background: '#2D5240', color: '#fff' }

export default function TipSettingsPage() {
  const [form, setForm] = useState<{ on: boolean; percents: string[] } | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null)
  const shown = (t: { on: boolean; percents: number[] }) => ({ on: t.on, percents: [0, 1, 2].map(i => (t.percents[i] ? String(t.percents[i]) : '')) })
  const take = (t: { on: boolean; percents: number[] }) => setForm(shown(t))
  // A second answer that comes late must not undo what the owner has already changed on screen.
  useEffect(() => { fetch('/api/pos/till-options', { cache: 'no-store' }).then(async r => { const d = await r.json(); if (r.ok && d.tips) setForm(now => now ?? shown(d.tips)); else throw new Error() }).catch(() => setSaid({ text: 'This could not be read. Reload the page.', bad: true })) }, [])
  async function save() {
    if (!form) return
    const percents = form.percents.map(Number).filter(n => n > 0 && n <= 100)
    if (percents.length === 0) { setSaid({ text: 'Enter at least one percentage.', bad: true }); return }
    setBusy(true); setSaid(null)
    const r = await fetch('/api/pos/till-options', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tips: { on: form.on, percents } }) }).catch(() => null)
    const d = await r?.json().catch(() => null)
    setBusy(false)
    if (r?.ok && d?.tips) { take(d.tips); setSaid({ text: 'Saved. A till that is open picks it up when it is reloaded.' }) } else setSaid({ text: d?.error ?? 'This was not saved. Try again.', bad: true })
  }
  return (
    <div style={{ padding: '24px 16px', maxWidth: 640, color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif" }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Tips</h1>
      <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 16px' }}>When this is on, the till offers a tip on card and cash sales. It is optional and nothing is chosen beforehand. Tips are kept apart from your sales.</p>
      {form && <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0' }}><span style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>Offer tips on the till</span><button type="button" role="switch" aria-checked={form.on} aria-label="Offer tips on the till" style={{ ...(form.on ? main : btn), minWidth: 64 }} onClick={() => setForm({ ...form, on: !form.on })}>{form.on ? 'On' : 'Off'}</button></div>
        {form.on && <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', padding: '8px 0' }}>{form.percents.map((v, i) => <label key={i} style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}><input inputMode="decimal" aria-label={`Choice ${i + 1}, percent`} value={v} onChange={e => setForm({ ...form, percents: form.percents.map((x, n) => (n === i ? e.target.value.replace(/[^\d.]/g, '').slice(0, 4) : x)) })} style={{ width: 72, minHeight: 44, boxSizing: 'border-box', fontSize: 16, textAlign: 'right', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'var(--bg-surface)', color: 'var(--text-primary)', padding: '0 10px' }} />%</label>)}</div>}
        {said && <p role={said.bad ? 'alert' : 'status'} style={{ fontSize: 14, padding: 10, borderRadius: 10, margin: '8px 0', background: said.bad ? '#5B1F1A' : '#2D5240', color: '#fff' }}>{said.text}</p>}
        <button type="button" style={{ ...main, marginTop: 8, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        <p style={{ fontSize: 14, marginTop: 20 }}><a href="/pos/reports/tips" style={{ color: 'inherit', textDecoration: 'underline', display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>See tips by person</a></p>
      </>}
      {!form && said && <p role="alert">{said.text}</p>}
    </div>
  )
}
