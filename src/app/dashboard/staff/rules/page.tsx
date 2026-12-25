'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/** TEAM-3 — roster rules: how many people by hour, what the auto-built week puts first, the owner's own stops, and areas. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { hourWord, PRIORITIES, type CoverRule, type SchedulePriority } from '@/lib/staff/cover-rules-words'
import type { TeamRules } from '@/lib/staff/team-rules'
import AutoRosterSettings from '@/components/staff/AutoRosterSettings'
import { btn, C, card, field, lab, para, row, send, Switch, Tabs } from '@/components/staff/hr-ui'

interface Site { id: string; name: string; cover: CoverRule[]; by_area?: Array<{ area_id: string; cover: CoverRule[] }> }
interface Data { rules: TeamRules; sites: Site[]; jobs: string[]; areas: Array<{ id: string; name: string; is_active: boolean }>; /** TEAM-7 — a rule can be for one area. */ can_area?: boolean }
const DAYS: Array<[number, string]> = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]
const daysWord = (d: number[]) => (d.length === 7 ? 'Every day' : DAYS.filter(([n]) => d.includes(n)).map(([, w]) => w).join(', '))
const HELP: Record<SchedulePriority, string> = {
  balanced: 'Shares shifts out, up to about 25 hours each for part-time and casual people, then whoever is free.',
  lowest_cost: 'Whoever costs least goes on first, compared on an ordinary weekday hour. The same few people can end up with most of the hours.',
  equal_hours: 'Whoever has the fewest hours that week goes on next.',
  past_pattern: 'People who have clocked on for that weekday in the last 8 weeks go on first.',
}

export default function RulesPage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [tab, setTab] = useState('cover'), [busy, setBusy] = useState(false), [site, setSite] = useState('')
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>('/api/staff/rules', { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tab') === 'build') setTab('build') }, [])
  const act = async (b: Record<string, unknown>) => { setBusy(true); const r = await send('/api/staff/rules', 'POST', b); setBusy(false); if (r) await load(); return !!r }
  const set = (b: Partial<TeamRules>) => void act({ action: 'settings', ...b })
  return (
    <div style={{ padding: '20px 16px', maxWidth: 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff/roster" style={{ color: C.muted, fontSize: 14, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>← Roster</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 10px' }}>Roster rules</h1>
      {d === 'failed' && <p style={para}>This could not be loaded. Reload the page.</p>}
      {!d && <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />}
      {d && d !== 'failed' && <>
        <Tabs on={tab} pick={setTab} tabs={[['cover', 'People needed'], ['build', 'Auto-built week'], ['stops', 'Stops, swaps, alerts'], ['areas', 'Areas']]} />
        {tab === 'cover' && (() => { const s = d.sites.find(x => x.id === site) ?? d.sites[0]; return !s ? <p style={para}>Add your outlet first. These rules belong to a site.</p> : <>
          {d.sites.length > 1 && <label style={lab}>Site<select value={s.id} onChange={e => setSite(e.target.value)} style={field}>{d.sites.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
          <p style={para}>The least you want on, by day and hour. The auto-built week works to it, and the roster check says where a week falls short. It never stops you publishing.</p>
          {s.cover.map((r, i) => <section key={i} style={card}><b style={{ fontSize: 15.5 }}>{daysWord(r.days)}, {hourWord(r.from)} to {hourWord(r.to)}</b><p style={para}>{r.min ? `At least ${r.min} ${r.min === 1 ? 'person' : 'people'}` : 'No minimum'}{r.role ? `, one of them down for ${r.role}` : ''}.</p><button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'cover', outlet_id: s.id, rules: s.cover.filter((_, n) => n !== i) })}>Remove</button></section>)}
          {(s.by_area ?? []).flatMap(g => g.cover.map((r, i) => <section key={g.area_id + i} style={card}><b style={{ fontSize: 15.5 }}>{d.areas.find(a => a.id === g.area_id)?.name ?? 'An area'}: {daysWord(r.days)}, {hourWord(r.from)} to {hourWord(r.to)}</b><p style={para}>{`At least ${r.min} ${r.min === 1 ? 'person' : 'people'} in that area.`}</p><button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'cover', outlet_id: s.id, area_id: g.area_id, rules: g.cover.filter((_, n) => n !== i) })}>Remove</button></section>))}
          {!s.cover.length && !s.by_area?.length && <p style={para}>No rules yet.</p>}
          <AddCover key={s.id + s.cover.length + JSON.stringify(s.by_area ?? []).length} jobs={d.jobs} areas={d.can_area ? d.areas.filter(a => a.is_active) : []} busy={busy} add={(r, area) => act({ action: 'cover', outlet_id: s.id, ...(area ? { area_id: area, rules: [...(s.by_area?.find(g => g.area_id === area)?.cover ?? []), { ...r, role: null }] } : { rules: [...s.cover, r] }) })} />
        </> })()}
        {tab === 'build' && <AutoRosterSettings jobs={d.jobs} />}
        {tab === 'build' && <section style={card} role="radiogroup" aria-label="What to put first">
          <b style={{ fontSize: 16 }}>Who goes on first</b><p style={{ ...para, marginTop: 4 }}>Leave, availability, rest and the 38-hour week are always kept, and so is the job a cover rule asks for. After that, put first:</p>
          {(Object.keys(PRIORITIES) as SchedulePriority[]).map(k => <label key={k} style={{ display: 'flex', gap: 12, minHeight: 44, padding: '8px 0', cursor: 'pointer' }}><input type="radio" name="priority" checked={d.rules.schedule_priority === k} disabled={busy} onChange={() => set({ schedule_priority: k })} style={{ width: 22, height: 22, marginTop: 2, flex: '0 0 auto' }} /><span style={{ fontSize: 15.5 }}>{PRIORITIES[k]}<span style={{ ...para, display: 'block', margin: '2px 0 0' }}>{HELP[k]}</span></span></label>)}
        </section>}
        {tab === 'stops' && <>
          <section style={card}><b style={{ fontSize: 16 }}>Stops</b><p style={para}>The roster check always warns about these. Switch one on and it is refused instead: you can&apos;t publish it, and staff can&apos;t swap into it or be given it as cover.</p>
            <Switch on={d.rules.block_lapsed} disabled={busy} label="A certificate that has run out" help="Uses the newest one on file. Someone with nothing on file is not stopped." flip={v => set({ block_lapsed: v })} />
            <Switch on={d.rules.block_rest} disabled={busy} label="Too little rest between shifts" help="The hours your award asks for. Swaps, open shifts and cover already keep this." flip={v => set({ block_rest: v })} />
            <Switch on={d.rules.block_over_38} disabled={busy} label="More than 38 hours in a week" help="Monday to Sunday, across all your sites." flip={v => set({ block_over_38: v })} />
            <Switch on={d.rules.block_training} disabled={busy} label="A must-do course not finished" help="Only courses you marked as must-do and gave to that person. Someone who was never given it is not stopped." flip={v => set({ block_training: v })} />
          </section>
          <section style={card}><b style={{ fontSize: 16 }}>Swaps</b>
            <Switch on={d.rules.swap_auto} disabled={busy} label="Let agreed swaps go through without me" help="Only when both people said yes, neither passes 38 hours, each is down for the job on the shift, and wages are known. Everything else still waits for you. Each one is logged." flip={v => set({ swap_auto: v })} />
            {d.rules.swap_auto && <Extra key={d.rules.swap_auto_max_cents} cents={d.rules.swap_auto_max_cents} busy={busy} save={c => set({ swap_auto_max_cents: c })} />}
          </section>
          <section style={card}><b style={{ fontSize: 16 }}>Running late</b>
            <Switch on={d.rules.tell_owner_late} disabled={busy} label="Tell my phone when someone has not clocked in" help="From 10 minutes after the start, checked every 15 minutes, once for each shift. Not between 9 pm and 7 am. Needs notifications switched on in your Aria app. It says the name and the start time, nothing else." flip={v => set({ tell_owner_late: v })} />
          </section>
        </>}
        {tab === 'areas' && <>
          <p style={para}>Parts of the shop, like Bar or Floor. Pick one on a shift, then see the roster by area.</p>
          {d.areas.map(a => <section key={a.id} style={{ ...card, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}><span style={{ fontSize: 15.5 }}>{a.name}{a.is_active ? '' : ' (off)'}</span><button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'area', id: a.id, name: a.name, on: !a.is_active })}>{a.is_active ? 'Switch off' : 'Switch on'}</button></section>)}
          <AddArea key={d.areas.length} busy={busy} add={n => void act({ action: 'area', id: null, name: n, on: true })} />
        </>}
      </>}
    </div>
  )
}

function AddCover({ jobs, areas, busy, add }: { jobs: string[]; /** Empty = a rule is for the whole shop only. */ areas: Array<{ id: string; name: string }>; busy: boolean; add: (r: CoverRule, area: string) => Promise<boolean> }) {
  const [area, setArea] = useState('')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]), [from, setFrom] = useState(7), [to, setTo] = useState(15), [min, setMin] = useState('2'), [role, setRole] = useState('')
  const n = Number(min), bad = !days.length ? 'Pick a day.' : to <= from ? 'The end has to be after the start.' : !(Number.isInteger(n) && n >= 0 && n <= 50) || (n === 0 && (!role || !!area)) ? 'Say how many people, or pick a job.' : null
  return <section aria-label="Add a rule" style={card}><b style={{ fontSize: 16 }}>Add a rule</b>
    <div role="group" aria-label="Days" style={row}>{DAYS.map(([d, w]) => <button key={d} type="button" aria-pressed={days.includes(d)} style={btn(days.includes(d))} onClick={() => setDays(x => x.includes(d) ? x.filter(y => y !== d) : [...x, d])}>{w}</button>)}</div>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0 10px' }}>
      <label style={lab}>From<select value={from} onChange={e => setFrom(Number(e.target.value))} style={field}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourWord(h)}</option>)}</select></label>
      <label style={lab}>To<select value={to} onChange={e => setTo(Number(e.target.value))} style={field}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h + 1}>{hourWord(h + 1)}</option>)}</select></label>
      <label style={lab}>At least this many<input inputMode="numeric" value={min} onChange={e => setMin(e.target.value)} style={field} /></label>
      {areas.length > 0 && <label style={lab}>Where<select value={area} onChange={e => setArea(e.target.value)} style={field}><option value="">The whole shop</option>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      {!area && <label style={lab}>One of them down for<select value={role} onChange={e => setRole(e.target.value)} style={field}><option value="">Anyone</option>{jobs.map(j => <option key={j} value={j}>{j}</option>)}</select></label>}
    </div>
    {bad && <p style={{ ...para, color: C.amber }}>{bad}</p>}
    <div style={row}><button type="button" disabled={busy || !!bad} style={btn(true)} onClick={() => void add({ days, from, to, min: n, role: role || null }, area)}>Add rule</button></div>
  </section>
}
function Extra({ cents, busy, save }: { cents: number; busy: boolean; save: (c: number) => void }) {
  const [v, setV] = useState((cents / 100).toFixed(2)), n = Math.round(Number(v) * 100), ok = v.trim() !== '' && n >= 0 && n <= 100_000
  return <div style={{ ...row, alignItems: 'end' }}><label style={{ ...lab, flex: '1 1 180px' }}>Most it may add to wages, $<input inputMode="decimal" value={v} onChange={e => setV(e.target.value)} style={field} /></label><button type="button" disabled={busy || !ok || n === cents} style={btn(true)} onClick={() => save(n)}>Save</button></div>
}
function AddArea({ busy, add }: { busy: boolean; add: (n: string) => void }) {
  const [v, setV] = useState('')
  return <div style={{ ...row, alignItems: 'end' }}><label style={{ ...lab, flex: '1 1 180px' }}>New area<input value={v} maxLength={60} onChange={e => setV(e.target.value)} style={field} /></label><button type="button" disabled={busy || !v.trim()} style={btn(true)} onClick={() => add(v.trim())}>Add area</button></div>
}
