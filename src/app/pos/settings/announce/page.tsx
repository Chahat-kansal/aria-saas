'use client'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { announceWords, type AnnounceSettings } from '@/lib/pos/announce'

/** M95 — spoken alerts, off until the owner turns them on. Same page as Tips. */
const btn: React.CSSProperties = { minHeight: 44, padding: '8px 16px', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
const main: React.CSSProperties = { ...btn, border: 'none', background: '#2D5240', color: '#fff' }
export default function AnnounceSettingsPage() {
  const read = useRead<{ announce: AnnounceSettings }>('/api/pos/till-options'), [mine, setMine] = useState<{ on: boolean; percent: string } | null>(null)
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null)
  const got = read.data?.announce, form = mine ?? (got ? { on: got.on, percent: String(got.percent) } : null)
  async function save() {
    if (!form) return
    const percent = Number(form.percent)
    if (!(percent >= 1 && percent <= 100)) { setSaid({ text: 'Enter a percentage from 1 to 100.', bad: true }); return }
    setBusy(true); setSaid(null)
    const r = await saveFetch('/api/pos/till-options', { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ announce: { on: form.on, percent } }) }).catch(() => null)
    setBusy(false); setSaid(r?.ok ? { text: 'Saved. A till that is open picks it up when it is reloaded.' } : { text: 'This was not saved. Try again.', bad: true })
  }
  function hear() { try { const u = new SpeechSynthesisUtterance(announceWords({ kind: 'drawer' })); u.lang = 'en-AU'; window.speechSynthesis.speak(u) } catch { setSaid({ text: 'This device has no voice, so it stays silent.', bad: true }) } }
  return (
    <div style={{ padding: '24px 16px', maxWidth: 640, color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif" }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Spoken alerts</h1>
      <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 16px' }}>The device says it out loud when a sale is voided, money is refunded, the drawer is opened with no sale, or staff take a big discount off. It names nobody. Customers can hear it.</p>
      {!form && <p>{read.error ? 'This could not be read. Reload the page.' : 'Loading…'}</p>}
      {form && <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0' }}><span style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>Say it out loud</span><button type="button" role="switch" aria-checked={form.on} aria-label="Say it out loud" style={{ ...(form.on ? main : btn), minWidth: 64 }} onClick={() => setMine({ ...form, on: !form.on })}>{form.on ? 'On' : 'Off'}</button></div>
        <label style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 0' }}>A big discount is <input inputMode="decimal" aria-label="Big discount, percent" value={form.percent} onChange={e => setMine({ ...form, percent: e.target.value.replace(/[^\d.]/g, '').slice(0, 4) })} style={{ width: 72, minHeight: 44, boxSizing: 'border-box', fontSize: 16, textAlign: 'right', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'var(--bg-surface)', color: 'var(--text-primary)', padding: '0 10px' }} />% of the order or more</label>
        {said && <p role={said.bad ? 'alert' : 'status'} style={{ fontSize: 14, padding: 10, borderRadius: 10, margin: '8px 0', background: said.bad ? '#5B1F1A' : '#2D5240', color: '#fff' }}>{said.text}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button type="button" style={{ ...main, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button><button type="button" style={btn} onClick={hear}>Hear it</button></div>
      </>}
    </div>
  )
}
