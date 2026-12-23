'use client'
/** TEAM-3 — a person's own check-ins and goals, as shared by the owner, with room for their own words. */
import { useCallback, useEffect, useState } from 'react'
import { formatAuDate } from '@/lib/date-au'
import { Btn, Card, FIELD, Label, Note, PageTop, send, T, Title } from '@/components/staff-app/ui'

interface Shared { checkins: Array<{ id: string; on: string; kind: string; went_well: string; work_on: string; next_on: string | null; reply: string | null }>; goals: Array<{ id: string; text: string; by: string | null; done_on: string | null }> }
const API = '/api/staff/portal/checkins', p: React.CSSProperties = { margin: '8px 0 0', fontSize: 15, lineHeight: 1.5, color: T.ink, whiteSpace: 'pre-wrap' }

export default function CheckinsPage() {
  const [d, setD] = useState<Shared | null | 'failed'>(null), [draft, setDraft] = useState<Record<string, string>>({}), [busy, setBusy] = useState(''), [err, setErr] = useState('')
  const load = useCallback(async () => { try { const r = await fetch(API); if (!r.ok) throw new Error(); setD(await r.json() as Shared) } catch { setD('failed') } }, [])
  useEffect(() => { void load() }, [load])
  const act = async (key: string, body: Record<string, unknown>) => { setBusy(key); setErr(''); const r = await send(API, 'POST', body); setBusy(''); if (r.ok) void load(); else setErr(r.error) }
  return (
    <div>
      <PageTop title="Check-ins and goals" sub="Only what your manager has shared with you." />
      {d === 'failed' && <Note>This could not be loaded. Check your signal and try again.</Note>}
      {!d && <div aria-busy="true" style={{ height: 120, borderRadius: 18, background: 'rgba(45,82,64,.08)' }} />}
      {err && <Note>{err}</Note>}
      {d && d !== 'failed' && <>
        {!d.checkins.length && !d.goals.length && <Card><p style={{ ...p, margin: 0 }}>Nothing here yet. When your manager shares a check-in or a goal, it shows on this page.</p></Card>}
        {d.goals.length > 0 && <><Title>Goals</Title><Card>{d.goals.map((g, i) => <label key={g.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', minHeight: 44, padding: '8px 0', borderTop: i ? '1px solid ' + T.line : 'none', fontSize: 15.5, color: T.ink, cursor: 'pointer' }}><input type="checkbox" checked={!!g.done_on} disabled={busy === g.id} onChange={e => void act(g.id, { action: 'goal', id: g.id, done: e.target.checked })} style={{ width: 24, height: 24, accentColor: '#2D5240', flexShrink: 0, margin: 0 }} /><span>{g.text}<span style={{ display: 'block', fontSize: 14, color: T.muted }}>{g.done_on ? `Done ${formatAuDate(g.done_on)}` : g.by ? `By ${formatAuDate(g.by)}` : ''}</span></span></label>)}</Card></>}
        {d.checkins.map(c => <div key={c.id}><Title>{c.kind === 'review' ? 'Review' : 'Check-in'}, {formatAuDate(c.on)}</Title><Card>
          {c.went_well && <p style={{ ...p, margin: 0 }}><b>Going well</b><br />{c.went_well}</p>}
          {c.work_on && <p style={p}><b>To work on</b><br />{c.work_on}</p>}
          {c.next_on && <p style={{ ...p, color: T.muted }}>Next one {formatAuDate(c.next_on)}</p>}
          {c.reply ? <p style={p}><b>Your words</b><br />{c.reply}</p> : <><Label text="Add your side (your manager sees this)"><textarea rows={3} maxLength={1500} value={draft[c.id] ?? ''} onChange={e => setDraft(v => ({ ...v, [c.id]: e.target.value }))} style={{ ...FIELD, resize: 'vertical' }} /></Label><Btn style={{ marginTop: 10 }} busy={busy === c.id} disabled={!(draft[c.id] ?? '').trim()} onClick={() => void act(c.id, { action: 'reply', id: c.id, text: draft[c.id] })}>Send</Btn></>}
        </Card></div>)}
      </>}
    </div>
  )
}
