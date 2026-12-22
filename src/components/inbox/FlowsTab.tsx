'use client'
import { useCallback, useEffect, useState } from 'react'
import { T, Btn, Card, Chip, inputStyle, api, ago } from './ui'
import type { Flow, Step, StepType, TriggerType, FlowLogEntry, Condition } from '@/lib/inbox/flows'

// INBOX-1 P4 — the automation builder. A trigger card, then a vertical chain of step cards joined by a
// line (the phone-sized form of a node graph): add, edit, move up/down, remove. Every automation starts
// OFF, and "send on its own" is a separate switch per automation — off means every message it would
// send waits as a draft in the conversation.

interface Resp {
  flows: Flow[]; log: FlowLogEntry[]; waiting: number; templates: Array<Omit<Flow, 'id' | 'updated_at'>>
  triggers: TriggerType[]; allowed: Record<TriggerType, StepType[]>; staff: Array<{ id: string; name: string }>
}

const TRIGGER_LABEL: Record<TriggerType, string> = {
  message: 'Any new customer message', keyword: 'A message with a keyword', new_customer: 'First message from someone new', tag: 'A tag is added',
  sale: 'A completed sale (with a customer)', booking: 'A new booking', schedule: 'On a schedule', low_stock: 'A product drops to its reorder level',
}
const STEP_LABEL: Record<StepType, string> = {
  reply: 'Send a message', draft: 'Aria drafts a reply (for approval)', tag: 'Add a tag', assign: 'Assign to staff', create_deal: 'Add to Pipeline',
  wait: 'Wait', condition: 'Only continue if…', handoff: 'Hand to a person', webhook: 'Notify another app (webhook)',
}
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const blank = (): Flow => ({ id: '', name: '', enabled: false, auto_send: false, trigger: { type: 'keyword', channel: 'any', keywords: [] }, steps: [], updated_at: '' })
const newId = () => Math.random().toString(36).slice(2, 10)

function StepEditor({ s, onChange, staff }: { s: Step; onChange: (s: Step) => void; staff: Resp['staff'] }) {
  switch (s.type) {
    case 'reply': return <textarea rows={3} maxLength={1000} value={s.text ?? ''} placeholder="Hi {name}, thanks for getting in touch with {business}…" onChange={e => onChange({ ...s, text: e.target.value })} style={{ ...inputStyle, minHeight: 80 }} />
    case 'tag': return <input value={s.tag ?? ''} placeholder="e.g. catering" onChange={e => onChange({ ...s, tag: e.target.value })} style={inputStyle} />
    case 'assign': return (
      <select value={s.assign_to ?? 'round_robin'} onChange={e => onChange({ ...s, assign_to: e.target.value })} style={inputStyle}>
        <option value="round_robin">Next in the rotation</option>
        {staff.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    )
    case 'create_deal': return (
      <div style={{ display: 'grid', gap: 6 }}>
        <input value={s.deal_title ?? ''} placeholder="Deal title" onChange={e => onChange({ ...s, deal_title: e.target.value })} style={inputStyle} />
        <select value={s.deal_kind ?? 'other'} onChange={e => onChange({ ...s, deal_kind: e.target.value as Step['deal_kind'] })} style={inputStyle}>
          <option value="catering">Catering</option><option value="event">Event</option><option value="large_order">Large order</option><option value="wholesale">Wholesale</option><option value="other">Other</option>
        </select>
      </div>
    )
    case 'wait': return (
      <select value={String(s.minutes ?? 60)} onChange={e => onChange({ ...s, minutes: Number(e.target.value) })} style={inputStyle}>
        {[60, 120, 240, 720, 1440, 2880, 10080].map(m => <option key={m} value={m}>{m < 1440 ? m / 60 + ' hour' + (m > 60 ? 's' : '') : m / 1440 + ' day' + (m > 1440 ? 's' : '')}</option>)}
      </select>
    )
    case 'condition': {
      const c: Condition = s.condition ?? { field: 'text_contains', value: '' }
      return (
        <div style={{ display: 'grid', gap: 6 }}>
          <select value={c.field} onChange={e => {
            const f = e.target.value as Condition['field']
            const next: Condition = f === 'has_customer' ? { field: f, value: true } : f === 'channel' ? { field: f, value: 'sms' } : f === 'within_hours' ? { field: f, value: true } : { field: f, value: '' }
            onChange({ ...s, condition: next })
          }} style={inputStyle}>
            <option value="text_contains">the message contains…</option><option value="channel">it came in on…</option><option value="has_customer">it is (or isn&apos;t) a known customer</option><option value="tag">the conversation has tag…</option>
          </select>
          {(c.field === 'text_contains' || c.field === 'tag') && <input value={String(c.value)} onChange={e => onChange({ ...s, condition: { ...c, value: e.target.value } as Condition })} style={inputStyle} />}
          {c.field === 'channel' && (
            <select value={String(c.value)} onChange={e => onChange({ ...s, condition: { field: 'channel', value: e.target.value as 'sms' } })} style={inputStyle}>
              <option value="sms">SMS</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="web">Website chat</option>
            </select>
          )}
          {c.field === 'has_customer' && (
            <select value={String(c.value)} onChange={e => onChange({ ...s, condition: { field: 'has_customer', value: e.target.value === 'true' } })} style={inputStyle}>
              <option value="true">a known customer</option><option value="false">someone new</option>
            </select>
          )}
        </div>
      )
    }
    case 'handoff': return <input value={s.note ?? ''} placeholder="Note for your team" onChange={e => onChange({ ...s, note: e.target.value })} style={inputStyle} />
    case 'webhook': return <input value={s.url ?? ''} placeholder="https://…" inputMode="url" onChange={e => onChange({ ...s, url: e.target.value })} style={inputStyle} />
    default: return <div style={{ fontSize: 12, color: T.soft }}>Aria writes a reply from your live menu, stock, hours, bookings and knowledge base. It waits in the conversation for someone to send.</div>
  }
}

function Builder({ init, r, onSaved, onCancel }: { init: Flow; r: Resp; onSaved: () => void; onCancel: () => void }) {
  const [f, setF] = useState<Flow>(init)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const allowed = r.allowed[f.trigger.type] ?? []
  const setStep = (i: number, s: Step) => setF({ ...f, steps: f.steps.map((x, k) => (k === i ? s : x)) })
  const moveStep = (i: number, d: -1 | 1) => { const st = [...f.steps]; const j = i + d; if (j < 0 || j >= st.length) return; [st[i], st[j]] = [st[j], st[i]]; setF({ ...f, steps: st }) }
  async function save() {
    setBusy(true); setErr(null)
    try { await api('/api/inbox/flows', { method: 'PUT', json: { flow: f } }); onSaved() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const t = f.trigger
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      <Card>
        <input aria-label="Automation name" value={f.name} placeholder="Name this automation" onChange={e => setF({ ...f, name: e.target.value })} style={{ ...inputStyle, fontWeight: 700 }} />
        <div style={{ fontSize: 12, color: T.soft, margin: '10px 0 4px', fontWeight: 700, textTransform: 'uppercase' }}>When</div>
        <select aria-label="Trigger" value={t.type} onChange={e => setF({ ...f, trigger: { type: e.target.value as TriggerType, channel: 'any' }, steps: f.steps.filter(s => (r.allowed[e.target.value as TriggerType] ?? []).includes(s.type)) })} style={inputStyle}>
          {r.triggers.map(x => <option key={x} value={x}>{TRIGGER_LABEL[x]}</option>)}
        </select>
        {t.type === 'keyword' && <input aria-label="Keywords" value={(t.keywords ?? []).join(', ')} placeholder="catering, platter, function" onChange={e => setF({ ...f, trigger: { ...t, keywords: e.target.value.split(',').map(k => k.trim()) } })} style={{ ...inputStyle, marginTop: 6 }} />}
        {t.type === 'tag' && <input aria-label="Tag" value={t.tag ?? ''} placeholder="vip" onChange={e => setF({ ...f, trigger: { ...t, tag: e.target.value } })} style={{ ...inputStyle, marginTop: 6 }} />}
        {t.type === 'sale' && <input aria-label="Minimum sale" inputMode="decimal" value={t.min_total ?? ''} placeholder="Only sales over $ (optional)" onChange={e => setF({ ...f, trigger: { ...t, min_total: e.target.value === '' ? null : Number(e.target.value) } })} style={{ ...inputStyle, marginTop: 6 }} />}
        {t.type === 'schedule' && (
          <div style={{ marginTop: 6, display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {DAYS.map((d, i) => { const on = (t.weekdays ?? []).includes(i); return <Chip key={d} active={on} onClick={() => setF({ ...f, trigger: { ...t, weekdays: on ? (t.weekdays ?? []).filter(x => x !== i) : [...(t.weekdays ?? []), i] } })}>{d}</Chip> })}
            </div>
            <select aria-label="Hour" value={String(t.hour ?? 9)} onChange={e => setF({ ...f, trigger: { ...t, hour: Number(e.target.value) } })} style={inputStyle}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00 (your venue&apos;s time)</option>)}
            </select>
          </div>
        )}
        {['message', 'keyword', 'new_customer'].includes(t.type) && (
          <select aria-label="Channel" value={t.channel ?? 'any'} onChange={e => setF({ ...f, trigger: { ...t, channel: e.target.value as Flow['trigger']['channel'] } })} style={{ ...inputStyle, marginTop: 6 }}>
            <option value="any">on any channel</option><option value="sms">on SMS</option><option value="email">on email</option><option value="whatsapp">on WhatsApp</option>
          </select>
        )}
        {(t.type === 'sale' || t.type === 'booking') && <div style={{ fontSize: 12, color: T.warn, marginTop: 6 }}>Messages from this automation are marketing: they only go to customers who opted in, with opt-out added.</div>}
      </Card>

      {f.steps.map((s, i) => (
        <div key={s.id}>
          <div aria-hidden style={{ width: 2, height: 16, background: T.sage, margin: '0 auto', opacity: 0.6 }} />
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: T.soft }}>{i + 1}</span>
              <span style={{ fontWeight: 700, flex: 1 }}>{STEP_LABEL[s.type]}</span>
              <Btn small onClick={() => moveStep(i, -1)} title="Move up">↑</Btn>
              <Btn small onClick={() => moveStep(i, 1)} title="Move down">↓</Btn>
              <Btn small danger onClick={() => setF({ ...f, steps: f.steps.filter((_, k) => k !== i) })} title="Remove">✕</Btn>
            </div>
            <StepEditor s={s} staff={r.staff} onChange={x => setStep(i, x)} />
          </Card>
        </div>
      ))}
      <div aria-hidden style={{ width: 2, height: 16, background: T.sage, margin: '0 auto', opacity: 0.6 }} />
      <Card>
        <select aria-label="Add a step" value="" onChange={e => { const type = e.target.value as StepType; if (type) setF({ ...f, steps: [...f.steps, { id: newId(), type }] }) }} style={inputStyle}>
          <option value="">＋ Add a step…</option>
          {allowed.map(x => <option key={x} value={x}>{STEP_LABEL[x]}</option>)}
        </select>
      </Card>

      <Card style={{ marginTop: 12 }}>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}>
          <input type="checkbox" checked={f.enabled} onChange={e => setF({ ...f, enabled: e.target.checked })} style={{ width: 22, height: 22 }} />
          <span>Turned on</span>
        </label>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}>
          <input type="checkbox" checked={f.auto_send} onChange={e => setF({ ...f, auto_send: e.target.checked })} style={{ width: 22, height: 22 }} />
          <span>Send on its own <span style={{ color: T.soft, fontSize: 12 }}>(off: every message waits as a draft for someone to send; webhooks are not called)</span></span>
        </label>
        {err && <div style={{ color: T.bad, fontSize: 13, margin: '6px 0' }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <Btn primary disabled={busy} onClick={() => void save()}>Save automation</Btn>
          <Btn onClick={onCancel}>Cancel</Btn>
        </div>
      </Card>
    </div>
  )
}

export default function FlowsTab() {
  const [r, setR] = useState<Resp | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [edit, setEdit] = useState<Flow | null>(null)
  const load = useCallback(async () => { try { setR(await api<Resp>('/api/inbox/flows')) } catch (e) { setErr((e as Error).message) } }, [])
  useEffect(() => { void load() }, [load])
  if (!r) return <div style={{ color: T.soft, padding: 16 }}>{err ?? 'Loading automations…'}</div>
  if (edit) return <Builder init={edit} r={r} onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); void load() }} />

  async function toggle(f: Flow) {
    try { await api('/api/inbox/flows', { method: 'PUT', json: { flow: { ...f, enabled: !f.enabled } } }); await load() } catch (e) { setErr((e as Error).message) }
  }
  async function remove(f: Flow) {
    if (!window.confirm('Delete the automation “' + f.name + '”? Messages it already sent or drafted stay in their conversations.')) return
    try { await api('/api/inbox/flows', { method: 'DELETE', json: { id: f.id } }); await load() } catch (e) { setErr((e as Error).message) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Btn primary onClick={() => setEdit(blank())}>＋ New automation</Btn>
        {r.waiting > 0 && <span style={{ fontSize: 12, color: T.soft }}>{r.waiting} waiting step{r.waiting > 1 ? 's' : ''} (checked hourly)</span>}
      </div>
      {err && <div style={{ color: T.bad, fontSize: 13 }}>{err}</div>}
      {r.flows.length === 0 && (
        <Card>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Start from one of these</div>
          <div style={{ display: 'grid', gap: 6 }}>
            {r.templates.map(t => <Btn key={t.name} onClick={() => setEdit({ ...t, id: '', updated_at: '', steps: t.steps.map(s => ({ ...s, id: newId() })) })} style={{ textAlign: 'left', whiteSpace: 'normal' }}>{t.name}</Btn>)}
          </div>
        </Card>
      )}
      {r.flows.map(f => (
        <Card key={f.id}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontWeight: 700 }}>{f.name}</div>
              <div style={{ fontSize: 12, color: T.soft }}>{TRIGGER_LABEL[f.trigger.type]} → {f.steps.map(s => STEP_LABEL[s.type]).join(' → ')}</div>
              <div style={{ fontSize: 12, color: f.enabled ? T.sage : T.soft }}>{f.enabled ? 'On' : 'Off'} · {f.auto_send ? 'sends on its own' : 'drafts for approval'}</div>
            </div>
            <Btn small onClick={() => void toggle(f)}>{f.enabled ? 'Turn off' : 'Turn on'}</Btn>
            <Btn small onClick={() => setEdit(f)}>Edit</Btn>
            <Btn small danger onClick={() => void remove(f)}>Delete</Btn>
          </div>
        </Card>
      ))}
      {r.log.length > 0 && (
        <Card>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Recent runs</div>
          {r.log.slice(0, 15).map((l, i) => (
            <div key={i} style={{ fontSize: 12, color: T.body, padding: '4px 0', borderTop: i ? '1px solid ' + T.rule : 'none' }}>
              <b>{l.flow}</b> · {ago(l.at)} ago — {l.did.join(' · ') || 'nothing to do'}
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}
