'use client'
import { useReader } from '@/lib/query/use-read'
/** TEAM-3 — someone is away for a few days: every shift they had, who is free, and one tap to put them on. Nobody is messaged from here. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { CoverPlan, PlanShift } from '@/lib/staff/cover-plan'
import { btn, C, card, field, lab, para, row, send } from '@/components/staff/hr-ui'

const day = (iso: string) => new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T12:00:00Z'))
const hm = (iso: string) => { const h = Number(iso.slice(11, 13)), m = iso.slice(14, 16); return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'am' : 'pm'}` }
const usd = (c: number) => '$' + (c / 100).toFixed(2)
type Plan = CoverPlan | null | 'failed' | 'loading'

export default function AwayPage() {
  const [team, setTeam] = useState<Array<{ id: string; name: string }>>([]), [who, setWho] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('')
  const [plan, setPlan] = useState<Plan>(null), [busy, setBusy] = useState(''), [said, setSaid] = useState('')
  const read = useReader()
  const load = useCallback(async (w: string, a: string, b: string) => {
    if (w && a && b) setPlan('loading')
    try { const j = await read<{ team?: typeof team; plan?: CoverPlan | null }>('/api/staff/cover/plan' + (w && a && b ? `?staff_id=${w}&from=${a}&to=${b}` : ''), { quiet: true }); setTeam(j.team ?? []); setPlan(j.plan ?? null); return true } catch { setPlan('failed'); return false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- team is only named for its type
  }, [read])
  useEffect(() => { const q = new URLSearchParams(window.location.search), w = q.get('who') ?? '', a = q.get('from') ?? '', b = q.get('to') ?? ''; setWho(w); setFrom(a); setTo(b); void load(w, a, b) }, [load])
  const put = async (s: PlanShift, staff: string | null) => {
    setBusy(s.id); setSaid('')
    const r = await send('/api/staff/cover', 'POST', staff ? { shift_id: s.id, action: 'assign', staff_id: staff } : { shift_id: s.id, action: 'open' })
    setBusy('')
    if (!r) return
    setSaid(staff ? `${s.free.find(p => p.id === staff)?.name} is on ${day(s.start)}.${s.published ? '' : ' That week is still a draft, so staff see it when you publish.'}` : `${day(s.start)} is offered to everyone who is free, in the staff app.`)
    await load(who, from, to)
  }
  const name = team.find(p => p.id === who)?.name ?? 'They'
  return (
    <div style={{ padding: '20px 16px', maxWidth: 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '10px 0' }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 6px' }}>Someone is away</h1>
      <p style={para}>Pick who and which days. You see each shift they had and who is free for it. This does not record leave: do that in Leave.</p>
      <section style={card}>
        <label style={{ ...lab, marginTop: 0 }}>Who<select value={who} onChange={e => setWho(e.target.value)} style={field}><option value="">Pick a person</option>{team.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}><label style={lab}>First day<input type="date" value={from} onChange={e => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value) }} style={field} /></label><label style={lab}>Last day<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} style={field} /></label></div>
        <div style={row}><button type="button" disabled={!who || !from || !to || to < from || plan === 'loading'} style={btn(true)} onClick={() => { setSaid(''); void load(who, from, to) }}>{plan === 'loading' ? 'Looking…' : 'Show their shifts'}</button></div>
      </section>
      {said && <p role="status" style={{ ...para, color: C.text }}>{said}</p>}
      {plan === 'failed' && <p style={para}>This could not be loaded. Check the dates and try again.</p>}
      {plan === 'loading' && <div aria-busy="true" style={{ height: 140, borderRadius: 12, background: C.card }} />}
      {plan && typeof plan === 'object' && <>
        {!plan.shifts.length && <p style={para}>{name} {name === 'They' ? 'have' : 'has'} no coming shifts on those days.</p>}
        {plan.shifts.map(s => <One key={s.id + s.free.length} s={s} busy={!!busy} saving={busy === s.id} put={x => void put(s, x)} />)}
        {plan.more > 0 && <p style={para}>{plan.more} more {plan.more === 1 ? 'shift' : 'shifts'} after these. Sort these out and they will show.</p>}
        {plan.beyond && <p style={para}>Only the next 28 days are shown.</p>}
      </>}
    </div>
  )
}
function One({ s, busy, saving, put }: { s: PlanShift; busy: boolean; saving: boolean; put: (staff: string | null) => void }) {
  const [who, setWho] = useState(s.pick ?? ''), p = s.free.find(x => x.id === who), diff = p?.cost_cents != null && s.was_cents != null ? p.cost_cents - s.was_cents : null
  return <section aria-label={day(s.start)} style={card}>
    <b style={{ fontSize: 15.5 }}>{day(s.start)}, {hm(s.start)} to {hm(s.end)}</b>{s.role && <span style={{ fontSize: 14.5, color: C.muted }}> {s.role}</span>}
    {s.free.length ? <label style={lab}>Who takes it<select value={who} onChange={e => setWho(e.target.value)} style={field}><option value="">Pick someone</option>{s.free.map(x => <option key={x.id} value={x.id}>{x.name}{x.has_skill === false ? ' (not down for this job)' : ''}{x.over_38 ? ' (passes 38 hours)' : ''}</option>)}</select></label> : <p style={{ ...para, color: C.amber }}>Nobody else is free for this one.</p>}
    {p && <p style={para}>{p.cost_cents == null ? 'Cost not known: no pay rate on file.' : `Costs ${usd(p.cost_cents)}${diff === null ? '' : diff === 0 ? ', the same' : `, ${usd(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}`}.`} {p.hours_week} h already that week.{p.over_38 ? ' This takes them past 38.' : ''}</p>}
    <div style={row}>{s.free.length > 0 && <button type="button" disabled={busy || !who} style={{ ...btn(true), opacity: busy || !who ? 0.55 : 1 }} onClick={() => put(who)}>{saving ? 'Saving…' : 'Put them on'}</button>}<button type="button" disabled={busy} style={btn()} onClick={() => put(null)}>Offer it to everyone free</button></div>
  </section>
}
