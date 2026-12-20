'use client'
import { useEffect, useState } from 'react'
import { T, Btn, Card, Chip, inputStyle, api, CHANNEL_META } from './ui'
import type { InboxSettings } from '@/lib/inbox/types'

// INBOX-1 — channels (with honest "connect" states), round-robin, and the owner's auto-reply switches.

interface Resp { settings: InboxSettings; staff: Array<{ id: string; name: string }>; channels: Record<string, { ready: boolean; needs: string[] }> }

const HOW: Record<string, string> = {
  sms: 'Point your ClickSend inbound SMS rule at /api/webhooks/clicksend-inbound?secret=… and put your ClickSend number below.',
  email: 'Add a Resend inbound webhook for email.received → /api/webhooks/inbox-email and put the address customers write to below.',
  whatsapp: 'In Meta for Developers, subscribe the WhatsApp “messages” webhook to /api/webhooks/inbox-whatsapp and put your phone number ID below.',
  web: 'Your website chat (Website chat settings) is already part of the inbox.',
}

export default function SettingsTab() {
  const [r, setR] = useState<Resp | null>(null)
  const [s, setS] = useState<InboxSettings | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { api<Resp>('/api/inbox/settings').then(x => { setR(x); setS(x.settings) }).catch(e => setMsg((e as Error).message)) }, [])
  if (!r || !s) return <div style={{ color: T.soft, padding: 16 }}>{msg ?? 'Loading settings…'}</div>

  async function save() {
    if (!s) return
    setBusy(true)
    try {
      const out = await api<{ settings: InboxSettings }>('/api/inbox/settings', { method: 'PUT', json: {
        auto_reply: s.auto_reply, reply_cap: s.reply_cap, account_rate_per_hour: s.account_rate_per_hour, round_robin: s.round_robin,
        assignees: s.assignees, sms_number: s.sms_number || null, email_address: s.email_address || '', wa_phone_number_id: s.wa_phone_number_id || '',
      } })
      setS(out.settings); setMsg('Saved')
    } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 }}>
      <Card>
        <div style={{ fontWeight: 800, marginBottom: 8 }}>Channels</div>
        {(['web', 'sms', 'email', 'whatsapp'] as const).map(ch => (
          <div key={ch} style={{ padding: '10px 0', borderTop: '1px solid ' + T.rule }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>{CHANNEL_META[ch].icon}</span><span style={{ fontWeight: 700, flex: 1 }}>{CHANNEL_META[ch].label}</span>
              <span style={{ fontSize: 12, color: r.channels[ch]?.ready ? T.sage : T.warn }}>{r.channels[ch]?.ready ? 'Connected' : 'Connect ' + CHANNEL_META[ch].label + ' to turn this on'}</span>
            </div>
            <div style={{ fontSize: 12, color: T.soft, marginTop: 4 }}>{HOW[ch]}</div>
            {!r.channels[ch]?.ready && r.channels[ch]?.needs.length > 0 && <div style={{ fontSize: 11, color: T.soft, marginTop: 2 }}>Needs: {r.channels[ch].needs.join(', ')}</div>}
            {ch === 'sms' && <input aria-label="ClickSend number" placeholder="Your ClickSend number, e.g. +61412345678" value={s.sms_number ?? ''} onChange={e => setS({ ...s, sms_number: e.target.value })} style={{ ...inputStyle, marginTop: 8 }} />}
            {ch === 'email' && <input aria-label="Inbox email address" placeholder="hello@yourcafe.com.au" value={s.email_address ?? ''} onChange={e => setS({ ...s, email_address: e.target.value })} style={{ ...inputStyle, marginTop: 8 }} />}
            {ch === 'whatsapp' && <input aria-label="WhatsApp phone number ID" inputMode="numeric" placeholder="Meta phone number ID" value={s.wa_phone_number_id ?? ''} onChange={e => setS({ ...s, wa_phone_number_id: e.target.value })} style={{ ...inputStyle, marginTop: 8 }} />}
          </div>
        ))}
      </Card>

      <Card>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>Who gets new conversations</div>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}>
          <input type="checkbox" checked={s.round_robin} onChange={e => setS({ ...s, round_robin: e.target.checked })} style={{ width: 22, height: 22 }} />
          <span>Share new conversations in turn (round-robin)</span>
        </label>
        <div style={{ fontSize: 12, color: T.soft, margin: '4px 0 8px' }}>Pick who is in the rotation — none picked means every active staff member.</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {r.staff.length === 0 && <span style={{ fontSize: 13, color: T.soft }}>No active staff yet — add them under Staff.</span>}
          {r.staff.map(p => {
            const on = s.assignees.includes(p.id)
            return <Chip key={p.id} active={on} onClick={() => setS({ ...s, assignees: on ? s.assignees.filter(x => x !== p.id) : [...s.assignees, p.id] })}>{p.name}</Chip>
          })}
        </div>
      </Card>

      <Card>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>Aria auto-reply</div>
        <div style={{ fontSize: 13, color: T.body, marginBottom: 8 }}>
          Off on every channel until you turn it on. Aria answers from your live menu, stock, hours and bookings and your knowledge base — never allergens (those always go to your team).
          After the cap, or when a customer asks for a person, the conversation is handed to your team.
        </div>
        {(['sms', 'email', 'whatsapp'] as const).map(ch => (
          <label key={ch} style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}>
            <input type="checkbox" checked={s.auto_reply[ch]} onChange={e => setS({ ...s, auto_reply: { ...s.auto_reply, [ch]: e.target.checked } })} style={{ width: 22, height: 22 }} />
            <span>{CHANNEL_META[ch].icon} {CHANNEL_META[ch].label}</span>
          </label>
        ))}
        <div style={{ fontSize: 12, color: T.soft }}>Your website chat answers with Aria as set in Website chat; taking a conversation over here stops it answering that visitor.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginTop: 8 }}>
          <label style={{ fontSize: 13 }}>Auto-replies per conversation before a person takes over
            <input type="number" min={1} max={10} value={s.reply_cap} onChange={e => setS({ ...s, reply_cap: Number(e.target.value) })} style={{ ...inputStyle, marginTop: 4 }} />
          </label>
          <label style={{ fontSize: 13 }}>Most auto-replies per hour (whole business)
            <input type="number" min={1} max={200} value={s.account_rate_per_hour} onChange={e => setS({ ...s, account_rate_per_hour: Number(e.target.value) })} style={{ ...inputStyle, marginTop: 4 }} />
          </label>
        </div>
      </Card>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <Btn primary disabled={busy} onClick={() => void save()}>Save settings</Btn>
        {msg && <span style={{ fontSize: 13, color: msg === 'Saved' ? T.sage : T.warn }}>{msg}</span>}
      </div>
    </div>
  )
}
