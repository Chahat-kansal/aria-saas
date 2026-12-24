'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/** TEAM-3 — sites: what each one is costing this week against its budget and its own sales, and who works where. */
import { useCallback, useEffect, useState, useRef } from 'react'
import Link from 'next/link'
import { addDaysYmd, formatAuDate } from '@/lib/date-au'
import type { Site, SitePerson, SiteWeek } from '@/lib/staff/sites'
import { btn, C, card, field, lab, para, row, send, Tabs } from '@/components/staff/hr-ui'

interface Data { sites: Site[]; people: SitePerson[]; week: string; lines: SiteWeek[] }
const money = (c: number) => '$' + (c / 100).toFixed(2)

export default function SitesPage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [week, setWeek] = useState(''), [tab, setTab] = useState('week'), [busy, setBusy] = useState(false)
  const read = useReader(), shown = useRef<string | null>(null)   // which one is on screen: another one's is never left there after a failure
  const load = useCallback(async () => { try { setD(await read<Data>('/api/staff/sites' + (week ? '?week=' + week : ''), { quiet: 'first' })); shown.current = week } catch { setD(p => (shown.current === week && p && p !== 'failed' ? p : 'failed')) } }, [week, read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  const act = async (b: Record<string, unknown>) => { setBusy(true); const r = await send('/api/staff/sites', 'POST', b); setBusy(false); if (r) await load() }
  return (
    <div style={{ padding: '20px 16px', maxWidth: 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '10px 0' }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 10px' }}>Sites</h1>
      {d === 'failed' && <p style={para}>This could not be loaded. Reload the page.</p>}
      {!d && <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />}
      {d && d !== 'failed' && (d.sites.length < 2 ? <p style={para}>You have one site, so everyone and every cost belongs to it. Add another under your outlets, and this page splits the week between them.</p> : <>
        <Tabs on={tab} pick={setTab} tabs={[['week', 'The week'], ['people', 'Who works where']]} />
        {tab === 'week' && <>
          <div style={{ ...row, alignItems: 'center', margin: '0 0 12px' }}><button type="button" aria-label="Week before" style={btn()} onClick={() => setWeek(addDaysYmd(d.week, -7))}>‹</button><b style={{ fontSize: 15 }}>{formatAuDate(d.week)} to {formatAuDate(addDaysYmd(d.week, 6))}</b><button type="button" aria-label="Week after" style={btn()} onClick={() => setWeek(addDaysYmd(d.week, 7))}>›</button></div>
          {d.lines.map(l => <Line key={l.id ?? 'none'} l={l} week={d.week} busy={busy} budget={c => void act({ action: 'budget', outlet_id: l.id, cents: c })} />)}
          <p style={para}>Hours count where the clock says they were worked. If the clock does not say, Aria uses the site whose published roster they match, then the person’s usual site. Rostered wages are at award rates.</p>
        </>}
        {tab === 'people' && <><p style={para}>Someone can be rostered at any site. Setting where they usually work is what lets Aria count their hours to the right place, and show who is helping out elsewhere.</p>{d.people.map(p => <Who key={p.id} p={p} sites={d.sites} busy={busy} save={(home, also) => void act({ action: 'person', staff_member_id: p.id, home, also })} />)}</>}
      </>)}
    </div>
  )
}

function Line({ l, week, busy, budget }: { l: SiteWeek; week: string; busy: boolean; budget: (cents: number | null) => void }) {
  const [v, setV] = useState(l.budget_cents ? (l.budget_cents / 100).toFixed(0) : ''), over = l.budget_cents !== null ? l.rostered_cents - l.budget_cents : null
  const cents = v.trim() === '' ? null : Math.round(Number(v) * 100), pct = l.sales_cents && l.worked_cents && !l.worked_unknown ? l.worked_cents / l.sales_cents * 100 : null
  const gap = (n: number) => (n ? ` ${n} ${n === 1 ? 'shift has' : 'shifts have'} no pay rate on file and ${n === 1 ? 'is' : 'are'} not in that.` : '')
  return <section aria-label={l.name} style={card}>
    <b style={{ fontSize: 16 }}>{l.name}</b>
    {l.id ? <>
      <p style={para}>Rostered: {l.rostered_hours ? <><b style={{ color: C.text }}>{l.rostered_hours} h, {money(l.rostered_cents)}</b>{l.published === false ? ' (draft, staff cannot see it yet)' : ''}.{gap(l.rostered_unknown)}</> : 'nothing yet.'}</p>
      {over !== null && l.rostered_hours > 0 && <p style={{ ...para, color: over > 0 ? C.amber : C.muted }}>{over > 0 ? `${money(over)} over its budget of ${money(l.budget_cents!)}.` : `${money(-over)} left of its budget of ${money(l.budget_cents!)}.`}{l.rostered_unknown ? ' It may be more: a rate is missing.' : ''}</p>}
    </> : <p style={para}>Hours or sales that nothing ties to a site. Set where people usually work, or let the till record its site.</p>}
    <p style={para}>Worked: {l.worked_hours ? <><b style={{ color: C.text }}>{l.worked_hours} h, {money(l.worked_cents)}</b>.{gap(l.worked_unknown)}{l.assumed ? ` ${l.assumed} ${l.assumed === 1 ? 'shift was' : 'shifts were'} put here because it is where they usually work.` : ''}</> : 'nothing on the clock yet.'}<br />Sales: {l.sales_cents === null ? 'none recorded for this site' : money(l.sales_cents)}{pct !== null ? `, so wages are ${pct.toFixed(1)}% of sales` : ''}.</p>
    {l.lent.length > 0 && <p style={para}>Helping out here from another site: {l.lent.map(x => `${x.name} (${x.hours} h)`).join(', ')}.</p>}
    {l.id && <div style={{ ...row, alignItems: 'end' }}><label style={{ ...lab, flex: '1 1 150px' }}>Weekly wage budget, $<input inputMode="decimal" value={v} placeholder="not set" onChange={e => setV(e.target.value)} style={field} /></label><button type="button" disabled={busy || cents === l.budget_cents || (cents !== null && !(cents > 0))} style={btn()} onClick={() => budget(cents)}>Save</button><a style={btn()} href={`/dashboard/staff/roster?site=${l.id}&week=${week}`}>Open its roster</a></div>}
  </section>
}
function Who({ p, sites, busy, save }: { p: SitePerson; sites: Site[]; busy: boolean; save: (home: string | null, also: string[]) => void }) {
  return <section aria-label={p.name} style={card}><b style={{ fontSize: 15.5 }}>{p.name}</b><span style={{ display: 'block', fontSize: 14, color: C.muted }}>{p.position || 'No job title'}</span>
    <label style={lab}>Usually works at<select value={p.home ?? ''} disabled={busy} onChange={e => save(e.target.value || null, p.also)} style={field}><option value="">Not said</option>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 16px', marginTop: 6 }}>{sites.filter(s => s.id !== p.home).map(s => <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 9, minHeight: 44, fontSize: 15, cursor: 'pointer' }}><input type="checkbox" checked={p.also.includes(s.id)} disabled={busy} onChange={e => save(p.home, e.target.checked ? [...p.also, s.id] : p.also.filter(x => x !== s.id))} style={{ width: 22, height: 22, accentColor: '#2D5240' }} />Also works at {s.name}</label>)}</div></section>
}
