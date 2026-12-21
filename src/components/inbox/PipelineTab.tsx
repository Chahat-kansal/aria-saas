'use client'
import { useCallback, useEffect, useState } from 'react'
import { T, Btn, Card, Chip, inputStyle, api, ago } from './ui'
import type { Deal, Stage, DealKind } from '@/lib/inbox/deals'

// INBOX-1 P3 — the pipeline board. Columns scroll sideways on a phone (one column a screen); a card moves
// with ← / → (thumb-friendly, no drag needed). Every move is logged on the deal.

const LABEL: Record<Stage, string> = { new: 'New enquiry', quoted: 'Quoted', confirmed: 'Confirmed', won: 'Won', lost: 'Lost' }
const KIND_LABEL: Record<DealKind, string> = { catering: 'Catering', event: 'Event', large_order: 'Large order', wholesale: 'Wholesale', other: 'Other' }
const money = (c: number) => '$' + (c / 100).toFixed(2)
interface Resp { deals: Deal[]; totals: Record<Stage, { count: number; value_cents: number; unknown: number }>; stages: Stage[]; kinds: DealKind[] }

export function NewDealForm({ threadId, customerId, defaultTitle, onDone }: { threadId?: string | null; customerId?: string | null; defaultTitle?: string; onDone: (d: Deal) => void }) {
  const [title, setTitle] = useState(defaultTitle ?? '')
  const [kind, setKind] = useState<DealKind>('catering')
  const [value, setValue] = useState('')
  const [due, setDue] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true); setErr(null)
    try {
      const v = value.trim() ? Math.round(Number(value) * 100) : null
      if (v != null && !Number.isFinite(v)) throw new Error('Value must be a number')
      const r = await api<{ deal: Deal }>('/api/inbox/deals', { method: 'POST', json: { title, kind, value_cents: v, due_date: due || null, thread_id: threadId ?? null, customer_id: customerId ?? null } })
      onDone(r.deal)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <input aria-label="Deal title" placeholder="e.g. 40 sandwiches for Friday's office lunch" value={title} onChange={e => setTitle(e.target.value)} style={inputStyle} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
        <select aria-label="Kind" value={kind} onChange={e => setKind(e.target.value as DealKind)} style={inputStyle}>
          {(Object.keys(KIND_LABEL) as DealKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <input aria-label="Value in dollars" inputMode="decimal" placeholder="Value $ (optional)" value={value} onChange={e => setValue(e.target.value)} style={inputStyle} />
        <input aria-label="Due date" type="date" value={due} onChange={e => setDue(e.target.value)} style={inputStyle} />
      </div>
      {err && <div style={{ color: T.bad, fontSize: 13 }}>{err}</div>}
      <Btn primary disabled={busy || !title.trim()} onClick={() => void save()}>Add to pipeline</Btn>
    </div>
  )
}

/** Thread tool (Conversations): make a deal from this conversation, linked to it and its customer. */
export function DealFromThread({ threadId, customerId, name }: { threadId: string; customerId: string | null; name: string | null }) {
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  if (done) return <span style={{ fontSize: 13, color: T.sage }}>✓ {done} added to Pipeline</span>
  if (!open) return <Btn small onClick={() => setOpen(true)}>＋ Deal</Btn>
  return (
    <Card style={{ width: '100%' }}>
      <NewDealForm threadId={threadId} customerId={customerId} defaultTitle={name ? name + ' — ' : ''} onDone={d => setDone(d.title)} />
    </Card>
  )
}

export default function PipelineTab() {
  const [r, setR] = useState<Resp | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(async () => { try { setR(await api<Resp>('/api/inbox/deals')) } catch (e) { setErr((e as Error).message) } }, [])
  useEffect(() => { void load() }, [load])

  async function move(d: Deal, to: Stage) {
    try { await api('/api/inbox/deals', { method: 'PATCH', json: { id: d.id, stage: to } }); await load() } catch (e) { setErr((e as Error).message) }
  }
  if (!r) return <div style={{ color: T.soft, padding: 16 }}>{err ?? 'Loading pipeline…'}</div>
  const stages = r.stages

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Btn primary onClick={() => setAdding(a => !a)}>{adding ? 'Close' : '＋ New deal'}</Btn>
        <span style={{ fontSize: 12, color: T.soft }}>Catering, events, large orders and wholesale — from enquiry to won.</span>
      </div>
      {adding && <Card><NewDealForm onDone={() => { setAdding(false); void load() }} /></Card>}
      {err && <div style={{ color: T.bad, fontSize: 13 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', scrollSnapType: 'x mandatory', paddingBottom: 8 }}>
        {stages.map((s, i) => {
          const tot = r.totals[s]
          const deals = r.deals.filter(d => d.stage === s)
          return (
            <div key={s} style={{ flex: '0 0 min(86vw, 280px)', scrollSnapAlign: 'start', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ padding: '6px 4px' }}>
                <div style={{ fontWeight: 800 }}>{LABEL[s]} <span style={{ color: T.soft, fontWeight: 500 }}>· {tot.count}</span></div>
                <div style={{ fontSize: 12, color: T.soft }}>
                  {tot.count === 0 ? 'Nothing here' : money(tot.value_cents) + (tot.unknown ? ' + ' + tot.unknown + ' with no value set' : '')}
                </div>
              </div>
              {deals.map(d => (
                <Card key={d.id} style={{ padding: 12 }}>
                  <button type="button" onClick={() => setOpen(open === d.id ? null : d.id)} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{d.title}</div>
                    <div style={{ fontSize: 12, color: T.soft, marginTop: 2 }}>
                      {KIND_LABEL[d.kind]} · {d.value_cents == null ? 'no value set' : money(d.value_cents)}{d.due_date ? ' · due ' + d.due_date : ''}
                    </div>
                  </button>
                  {open === d.id && (
                    <div style={{ fontSize: 12, color: T.soft, marginTop: 6 }}>
                      {d.thread_id && <div><a href="/dashboard/inbox/conversations" style={{ color: T.sage }}>From a conversation</a></div>}
                      {d.history.slice().reverse().map((h, k) => <div key={k}>{ago(h.at)} ago · {h.from ? LABEL[h.from] + ' → ' : ''}{LABEL[h.to]} ({h.actor})</div>)}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    {i > 0 && <Btn small onClick={() => void move(d, stages[i - 1])}>←</Btn>}
                    {i < stages.length - 2 && <Btn small onClick={() => void move(d, stages[i + 1])}>→ {LABEL[stages[i + 1]]}</Btn>}
                    {s !== 'won' && s !== 'lost' && <Chip onClick={() => void move(d, 'won')}>Won</Chip>}
                    {s !== 'won' && s !== 'lost' && <Chip onClick={() => void move(d, 'lost')}>Lost</Chip>}
                  </div>
                </Card>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
