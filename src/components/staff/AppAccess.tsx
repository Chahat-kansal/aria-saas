'use client'
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

/** TEAM-8 S3 — a lost phone, or someone who should not have the staff app now. The owner's switch, on the person's page. Two taps to switch off. */
const BTN = { minHeight: 44, padding: '0 16px', fontSize: 14, borderRadius: 10, background: 'none', cursor: 'pointer', fontFamily: 'inherit' } as const
const LINE = '1px solid var(--team-line, rgba(127,184,151,0.2))', BAD = 'var(--team-bad, #ef4444)', OK = 'var(--team-accent, #7FB897)'
export function AppAccess({ staffId, name, on, onChanged }: { staffId: string; name: string; on: boolean; onChanged: () => void }) {
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const set = async (to: boolean) => {
    setBusy(true); setMsg(null)
    try {
      const r = await saveFetch(`/api/staff/${staffId}/access`, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: to }) })
      const j = await r.json().catch(() => ({})) as { error?: string }
      if (r.ok) { setAsking(false); setMsg({ ok: true, text: to ? `${name} can use the staff app again. They sign in as before.` : `${name} is signed out on every phone.` }); onChanged() }
      else setMsg({ ok: false, text: j.error ?? 'That did not save. Try again.' })
    } catch { setMsg({ ok: false, text: 'No connection, so this may not have been saved. Try again.' }) }
    setBusy(false)
  }
  return (
    <section aria-label="Staff app access" className="rounded-xl px-4 py-3" style={{ border: LINE }}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p style={{ margin: 0, fontSize: 14, color: 'var(--text-primary, #E8EDE7)' }}>{on ? <><b>Staff app is on.</b> Lost phone, or time to stop? Switch it off here.</> : <><b>Staff app is off.</b> {name} cannot sign in to it.</>}</p>
        {on ? !asking && <button type="button" data-testid="login-off" data-state="on" onClick={() => { setAsking(true); setMsg(null) }} style={{ ...BTN, border: LINE, color: BAD }}>Switch off app access</button>
          : <button type="button" data-testid="login-off" data-state="off" disabled={busy} onClick={() => void set(true)} style={{ ...BTN, border: LINE, color: OK }}>{busy ? 'Saving…' : 'Switch app access on'}</button>}
      </div>
      {on && asking && (
        <div style={{ marginTop: 10 }}>
          <p style={{ margin: '0 0 10px', fontSize: 14, color: 'var(--text-secondary, #A8B5A8)' }}>{name} is signed out on every phone and their calendar link stops. Their shifts, hours and pay stay as they are. They stay on your team.</p>
          <div className="flex gap-2 flex-wrap">
            <button type="button" data-testid="login-off-confirm" disabled={busy} onClick={() => void set(false)} style={{ ...BTN, border: '1px solid ' + BAD, color: BAD, fontWeight: 600 }}>{busy ? 'Switching off…' : 'Yes, switch it off'}</button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} style={{ ...BTN, border: LINE, color: 'var(--text-secondary, #A8B5A8)' }}>Keep it on</button>
          </div>
        </div>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} data-testid={msg.ok ? undefined : 'save-failed'} style={{ margin: '10px 0 0', fontSize: 14, color: msg.ok ? OK : BAD }}>{msg.text}</p>}
    </section>
  )
}
