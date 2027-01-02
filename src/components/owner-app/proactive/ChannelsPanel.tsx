'use client'
import { useCallback, useEffect, useState } from 'react'
import { INK, SUBTEXT, BORDER, ACCENT } from '@/app/owner/theme'
import { ToggleSquash } from '@/components/motion/ToggleSquash'

/**
 * PARITY-12 P3 — how Aria reaches the owner: channels (each says whether it is connected), what Aria sends
 * (morning brief, nudges for decisions, weekly recap), quiet hours, and linking a phone so the owner can
 * text Aria. Saving here is the opt-in: until then, nothing new is sent.
 */
type Ch = 'push' | 'email' | 'sms' | 'whatsapp'
interface Prefs {
  push: { on: boolean }; email: { on: boolean }
  sms: { on: boolean; phone: string | null; verified_at: string | null }
  whatsapp: { on: boolean; phone: string | null; verified_at: string | null }
  quiet: { start: number; end: number }; brief: { on: boolean; hour: number }; nudges: { on: boolean }; a_day?: number; approve_links: { on: boolean }
  recap: { on: boolean; weekday: number; hour: number }
  verifying: { channel: 'sms' | 'whatsapp'; phone_last3: string } | null
}
interface State { prefs: Prefs; connected: Record<Ch, boolean>; inbound: { sms: boolean; email: boolean; email_address: string | null; whatsapp: boolean } }

const LABEL: Record<Ch, string> = { push: 'Phone notifications', email: 'Email', sms: 'Text message (SMS)', whatsapp: 'WhatsApp' }
const CONNECT: Record<Ch, string> = { push: 'Connect web push (VAPID keys) to turn this on.', email: 'Connect Resend to turn this on.', sms: 'Connect ClickSend to turn this on.', whatsapp: 'Connect a WhatsApp provider to turn this on.' }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const hourLabel = (h: number) => (h % 12 || 12) + (h < 12 ? 'am' : 'pm')

const row: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 44, padding: '6px 0', borderBottom: '1px solid ' + BORDER }
const sel: React.CSSProperties = { minHeight: 44, fontSize: 16, borderRadius: 8, border: '1px solid ' + BORDER, padding: '0 8px', background: '#fff', color: INK }

function Toggle({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  // MICRO-10 01 — the same switch (role, name, state, disabled), now with the squash-and-stretch thumb.
  return <ToggleSquash checked={on} onChange={onChange} label={label} disabled={disabled} />
}

export function ChannelsPanel() {
  const [s, setS] = useState<State | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [linking, setLinking] = useState<'sms' | 'whatsapp' | null>(null)

  const load = useCallback(async () => {
    const r = await fetch('/api/owner/channels')
    if (!r.ok) { setMsg('Could not load your alert settings.'); return }
    setS(await r.json())
  }, [])
  useEffect(() => { load() }, [load])

  async function post(body: Record<string, unknown>) {
    const r = await fetch('/api/owner/channels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) setMsg(String(j.error ?? 'That did not save.'))
    return { ok: r.ok, j }
  }
  async function save(patch: Record<string, unknown>) {
    const { ok, j } = await post({ op: 'save', prefs: patch })
    if (ok && s) { setS({ ...s, prefs: j.prefs }); setMsg('Saved.') }
  }

  if (!s) return <section style={{ marginTop: 24, fontSize: 13, color: SUBTEXT }}>{msg ?? 'Loading alerts…'}</section>
  const p = s.prefs

  return (
    <section style={{ marginTop: 28, color: INK }}>
      <div style={{ fontWeight: 700, fontSize: 18, color: INK }}>How Aria reaches you</div>
      <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 4, lineHeight: 1.5 }}>Aria only interrupts you when something needs a decision. Nothing new is sent until you save here.</div>

      {(['push', 'email', 'sms', 'whatsapp'] as Ch[]).map(ch => {
        const linked = ch === 'sms' || ch === 'whatsapp' ? !!p[ch].verified_at : true
        return (
          <div key={ch} style={row}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, color: INK }}>{LABEL[ch]}</div>
              <div style={{ fontSize: 12, color: SUBTEXT }}>
                {!s.connected[ch] ? CONNECT[ch]
                  : (ch === 'sms' || ch === 'whatsapp') ? (linked ? 'Linked to ' + (p[ch].phone ?? '').replace(/.(?=.{3})/g, '•') : 'Link your mobile to use this.') : 'Connected'}
              </div>
            </div>
            {(ch === 'sms' || ch === 'whatsapp') && s.connected[ch] && !linked
              ? <button onClick={() => { setLinking(ch); setMsg(null) }} style={{ ...sel, fontWeight: 600 }}>Link</button>
              : <Toggle label={LABEL[ch]} on={p[ch].on} disabled={!s.connected[ch] || !linked} onChange={v => save({ [ch]: { on: v } })} />}
          </div>
        )
      })}

      {linking && (
        <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: '#fff', border: '1px solid ' + BORDER }}>
          {!p.verifying ? (<>
            <label style={{ fontSize: 13, color: INK }}>Your mobile number
              <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="04xx xxx xxx" style={{ ...sel, width: '100%', boxSizing: 'border-box', marginTop: 6 }} />
            </label>
            <button style={{ ...sel, marginTop: 8, fontWeight: 600 }} onClick={async () => { const r = await post({ op: 'verify_start', channel: linking, phone }); if (r.ok) { setMsg('Code sent.'); load() } }}>Send me a code</button>
          </>) : (<>
            <label style={{ fontSize: 13, color: INK }}>The 6-digit code sent to •••{p.verifying.phone_last3}
              <input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" style={{ ...sel, width: '100%', boxSizing: 'border-box', marginTop: 6 }} />
            </label>
            <button style={{ ...sel, marginTop: 8, fontWeight: 600 }} onClick={async () => { const r = await post({ op: 'verify_finish', code }); if (r.ok) { setLinking(null); setCode(''); setMsg('Linked. You can now text Aria from this number.'); load() } }}>Confirm</button>
          </>)}
        </div>
      )}

      <div style={{ fontWeight: 600, fontSize: 15, color: INK, marginTop: 18 }}>What Aria sends</div>
      <div style={row}><span style={{ fontSize: 15 }}>Morning brief</span>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select aria-label="Brief time" style={sel} value={p.brief.hour} onChange={e => save({ brief: { hour: Number(e.target.value) } })}>
            {[5, 6, 7, 8, 9, 10].map(h => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select>
          <Toggle label="Morning brief" on={p.brief.on} onChange={v => save({ brief: { on: v } })} />
        </span>
      </div>
      <div style={row}><span style={{ fontSize: 15 }}>Nudges when a decision needs you</span><Toggle label="Nudges" on={p.nudges.on} onChange={v => save({ nudges: { on: v } })} /></div>
      <div style={row}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, color: INK }}>At most this many a day</div>
          <div style={{ fontSize: 13, color: SUBTEXT, lineHeight: 1.5 }}>The most important come first. The rest wait in Decisions and in your next brief. Safety, fraud and food-safety alerts always come through, day or night.</div>
        </div>
        <select aria-label="Interruptions a day" style={sel} value={p.a_day ?? 6} onChange={e => save({ a_day: Number(e.target.value) })}>
          {[0, 2, 4, 6, 8, 10, 15, 20].map(n => <option key={n} value={n}>{n === 0 ? 'None' : n}</option>)}
        </select>
      </div>
      <div style={row}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, color: INK }}>Approve from a link</div>
          <div style={{ fontSize: 12, color: SUBTEXT, lineHeight: 1.5 }}>A text or email with a link for each thing waiting. You see what it is and press Approve, with no sign-in, so anyone holding your phone could too. Works once, for 2 hours. Money, pay and bank details always ask you to sign in.</div>
        </div>
        <Toggle label="Approve from a link" on={p.approve_links.on} onChange={v => save({ approve_links: { on: v } })} />
      </div>
      <div style={row}><span style={{ fontSize: 15 }}>Weekly recap</span>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select aria-label="Recap day" style={sel} value={p.recap.weekday} onChange={e => save({ recap: { weekday: Number(e.target.value) } })}>
            {DAYS.map((d, i) => <option key={d} value={i}>{d.slice(0, 3)}</option>)}
          </select>
          <Toggle label="Weekly recap" on={p.recap.on} onChange={v => save({ recap: { on: v } })} />
        </span>
      </div>
      <div style={row}><span style={{ fontSize: 15 }}>Quiet hours</span>
        <span style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
          <select aria-label="Quiet from" style={sel} value={p.quiet.start} onChange={e => save({ quiet: { start: Number(e.target.value) } })}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select>to
          <select aria-label="Quiet until" style={sel} value={p.quiet.end} onChange={e => save({ quiet: { end: Number(e.target.value) } })}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select>
        </span>
      </div>

      <div style={{ fontWeight: 600, fontSize: 15, color: INK, marginTop: 18 }}>Message Aria</div>
      <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 4, lineHeight: 1.5 }}>
        {p.sms.verified_at && s.inbound.sms ? 'Text Aria from your linked number — ask anything, or reply YES with the code to approve. ' : 'Link your mobile above to text Aria. '}
        {s.inbound.email && s.inbound.email_address ? 'Email ' + s.inbound.email_address + ' from your sign-in address. ' : 'Email to Aria turns on once inbound email is connected. '}
        {s.inbound.whatsapp ? (p.whatsapp.verified_at ? 'WhatsApp works from your linked number.' : '') : 'WhatsApp turns on once a provider is connected.'}
        {' '}Aria never answers anyone else — an unknown number or address gets no business information.
      </div>
      {msg && <div role="status" style={{ marginTop: 10, fontSize: 13, color: INK }}>{msg}</div>}
    </section>
  )
}
