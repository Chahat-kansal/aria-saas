'use client'
/**
 * M33 — one page, three parts: today's checks, the record for any dates (to print), and the list of what is checked (the owner's).
 * Laid out like the daily log sheets kitchens use and the apps that replaced them: one line per fridge, what it read, who and when beside it,
 * and a reading out of range opens the question before it can be saved.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { kept as allKept, forgetCheck, readToday, sendKept, waitingEntries, writeCheck, type FoodAnswer, type Kept } from '@/lib/food/keep'
import { atSite, buildRecord, judge, limitWords, listOn, live, missing, NOT_A_GUARANTEE, openCooling, type Check, type Entry, type RecordRow } from '@/lib/food/record'
import { runRead } from '@/lib/query/client'
import { fromTypedTime, toTypedTime, venueTime, venueYmd } from '@/lib/ui/venue-time'
import { newId } from '@/lib/staff/offline-clock'
import FoodList from './FoodList'
import s from './food.module.css'

const DID = ['Moved the food somewhere colder or hotter', 'Threw the food out', 'Adjusted the unit and will check again', 'Called for a repair', 'Sent it back']
type Draft = Partial<Check> & Pick<Check, 'kind' | 'name'>

/** One form for every kind of check. What it asks depends on the kind; what it does not know it asks for. */
function CheckForm({ draft, tz, batch, onSave, onClose }: { draft: Draft; tz: string; batch: Entry[]; onSave: (c: Check) => Promise<string | null>; onClose: () => void }) {
  const [now] = useState(() => new Date().toISOString())
  const [name, setName] = useState(draft.name), [reading, setReading] = useState(''), [at, setAt] = useState(toTypedTime(draft.at ?? now, tz)), [timed, setTimed] = useState(!!draft.at), [supplier, setSupplier] = useState(draft.supplier ?? ''), [side, setSide] = useState<Check['side'] | ''>(draft.kind === 'delivery' ? draft.side ?? 'cold' : draft.side ?? '')
  const [minutes, setMinutes] = useState(''), [done, setDone] = useState(''), [note, setNote] = useState(''), [why, setWhy] = useState(''), [said, setSaid] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const k = draft.kind, typed = reading.trim().replace(',', '.'), number = typed === '' || Number.isNaN(Number(typed)) ? null : Number(typed)
  const check = (): Check => ({
    id: newId(), made_at: new Date().toISOString(), at: timed ? (draft.at && at === toTypedTime(draft.at, tz) ? draft.at : fromTypedTime(at, tz) ?? '') : new Date().toISOString(), kind: k, on: draft.on ?? null, name: name.trim(), side: side || null, limit: k === 'delivery' ? (side === 'cold' ? 5 : side === 'hot' ? 60 : null) : draft.limit ?? null,
    reading: k === 'clean' || k === 'note' || draft.step === 'start' ? null : number, minutes: k === 'reheat' && minutes ? Math.round(Number(minutes)) || 0 : null, step: draft.step ?? null, batch: k === 'cooling' ? draft.batch ?? newId() : null, supplier: supplier.trim() || null, done: done.trim() || null, note: note.trim() || null, fixes: draft.fixes ?? null, why: why.trim() || null, about: draft.about ?? null,
  })
  const j = number === null && draft.step !== 'to21' && draft.step !== 'to5' ? null : number === null ? null : judge(check(), batch), out = j?.ok === false
  const save = async () => {
    const c = check(), no = Date.parse(c.at) > Date.now() + 60_000 ? 'That time has not come yet.' : missing(c, batch)
    if (no) { setSaid(no); return }
    setBusy(true); const r = await onSave(c); setBusy(false); setSaid(r)
  }
  const food = k === 'cooling' || k === 'reheat' || k === 'delivery', reads = k !== 'clean' && k !== 'note' && draft.step !== 'start'
  return (
    <form className={s.form} onSubmit={e => { e.preventDefault(); void save() }}>
      <h3>{draft.fixes ? `Change: ${draft.name}` : k === 'note' ? `Add what was done: ${draft.name}` : k === 'temp' || draft.step === 'to21' || draft.step === 'to5' ? draft.name : { cooling: 'Start cooling a food', reheat: 'Reheated a food', delivery: 'A delivery came', clean: draft.name }[k]}</h3>
      {draft.fixes && <p className={s.soft}>The first entry stays on the record, with this one beside it.</p>}
      {k === 'delivery' && <label>Supplier<input value={supplier} maxLength={120} onChange={e => setSupplier(e.target.value)} /></label>}
      {food && !draft.batch && <label>Which food<input value={name} maxLength={120} onChange={e => setName(e.target.value)} /></label>}
      {k === 'delivery' && <label>It should arrive<select value={side ?? ''} onChange={e => setSide(e.target.value as Check['side'] | '')}><option value="cold">Cold, 5°C or colder</option><option value="hot">Hot, 60°C or hotter</option><option value="frozen">Frozen</option><option value="">At any temperature</option></select></label>}
      {k === 'cooling' && draft.step === 'start' && <p className={s.soft}>The time it was at 60°C. Aria then shows when 21°C and 5°C are due.</p>}
      <div className={s.two}>
        {reads && !(k === 'delivery' && !side) && <label>Temperature, °C{k === 'delivery' && side === 'frozen' ? ' (if you took it)' : ''}<input autoFocus={k === 'temp' || !!draft.step} inputMode="text" autoComplete="off" value={reading} onChange={e => setReading(e.target.value)} placeholder={draft.limit != null && draft.side ? limitWords(draft.side, draft.limit) : undefined} /></label>}
        {k === 'reheat' && <label>Minutes it took<input inputMode="numeric" value={minutes} onChange={e => setMinutes(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>}
      </div>
      {timed ? <label>When<input type="datetime-local" value={at} onChange={e => setAt(e.target.value)} /><span className={s.soft}>A time more than half an hour ago is marked as written down late.</span></label> : <p style={{ margin: 0 }}>Now. <button type="button" className={s.link} onClick={() => setTimed(true)}>It was earlier</button></p>}
      {out && <div><p className={s.warn}>Out of range: it should be {j!.rule}. What did you do?</p><div className={s.bar} style={{ margin: '6px 0' }}>{DID.map(d => <button key={d} type="button" aria-pressed={done === d} onClick={() => setDone(d)}>{d}</button>)}</div><label>In your own words<textarea value={done} maxLength={500} onChange={e => setDone(e.target.value)} /></label></div>}
      {draft.fixes && <label>Why is it being changed<input value={why} maxLength={300} onChange={e => setWhy(e.target.value)} /></label>}
      {(k === 'note' || k === 'delivery' || k === 'clean') && <label>{k === 'note' ? 'What was done' : 'Note (optional)'}<textarea value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>}
      {said && <p role="alert" className={s.warn}>{said}</p>}
      <div className={s.bar} style={{ margin: 0 }}><button type="submit" className={s.main} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </form>
  )
}

function Row({ r, edit }: { r: RecordRow; edit?: (k: 'fix' | 'note', r: RecordRow) => void }) {
  return (
    <div className={s.row} data-food-row={r.id}>
      <div>
        <span className={r.replaced ? s.struck : undefined}><b>{r.time}</b> {r.what}{r.result ? <>: <b>{r.result}</b></> : null}</span>
        {r.ok === false && !r.replaced && <span className={s.warn}> Out of range (should be {r.rule})</span>}
        <p className={s.soft}>By {r.by}{r.source === 'stock' ? ', in the stock app or at closing' : ''}{r.waiting ? '. On this phone, not sent yet' : ''}</p>
        {r.done && <p>What was done: {r.done}</p>}
        {[...r.late, ...r.notes, r.replaced ?? ''].filter(Boolean).map(t => <p key={t} className={s.soft}>{t}</p>)}
      </div>
      {edit && !r.waiting && !r.replaced && <div className={`${s.noprint} ${s.under}`}><button type="button" className={s.link} onClick={() => edit('note', r)}>Add a note</button>{r.source === 'record' && <button type="button" className={s.link} onClick={() => edit('fix', r)}>Change</button>}</div>}
    </div>
  )
}

export default function FoodSafety({ light }: { light?: boolean }) {
  const [d, setD] = useState<FoodAnswer | null>(null), [old, setOld] = useState(false), [no, setNo] = useState<string | null>(null), [loading, setLoading] = useState(true), [tab, setTab] = useState<'today' | 'record' | 'list'>('today')
  const [open, setOpen] = useState<{ key: string; draft: Draft } | null>(null), [msg, setMsg] = useState<string | null>(null), [mine, setMine] = useState<Kept[]>([])
  const [picked, setPicked] = useState<string | null>(() => { try { return localStorage.getItem('aria_food_site') } catch { return null } })
  const pick = (id: string) => { setPicked(id); setOpen(null); setMsg(null); try { localStorage.setItem('aria_food_site', id) } catch { /* picked again next time */ } }
  const load = useCallback(async () => {
    const r = await readToday(); setNo(r.said); setOld(r.old); setD(r.data); setMine(allKept()); setLoading(false)
    if (r.data && !r.old && await sendKept(r.data.me.id) > 0) { const again = await readToday(); if (again.data) setD(again.data) }
    setMine(allKept())
  }, [])
  useEffect(() => {
    void load()
    const back = () => void load(); window.addEventListener('online', back)
    const t = setInterval(() => { if (allKept().length && navigator.onLine !== false) void load() }, 30_000)
    return () => { window.removeEventListener('online', back); clearInterval(t) }
  }, [load])

  // The phone may still hold yesterday's answer: today is today's date at the shop.
  const today = d ? venueYmd(new Date().toISOString(), d.tz) : '', sites = d?.sites ?? [], main = sites[0]?.id ?? null, site = sites.find(x => x.id === picked)?.id ?? sites.find(x => x.id === d?.home)?.id ?? main, versions = d ? atSite(d.versions, site, main) : [], list = d ? listOn(versions, today) : null
  const entries = useMemo(() => { if (!d) return []; const all = (() => { const have = new Set(d.entries.map(e => e.id)); return [...d.entries, ...mine.filter(k => k.me === d.me.id && !k.refused).flatMap(k => waitingEntries(d.me.id).filter(e => e.id === k.check.id && !have.has(e.id)))] })(); return atSite(all, site, main).sort((a, b) => a.at.localeCompare(b.at)) /* the last one is the latest, whatever order they came in */ }, [d, mine, site, main])
  const shell = (c: React.ReactNode) => <main className={`${s.page} ${light ? s.light : ''}`} id="food-record">{c}</main>
  if (loading) return shell(<p role="status" className={s.soft}>Loading…</p>)
  if (!d) return shell(<><h1>Food safety checks</h1><p role="alert">{no ?? 'This cannot be opened with no connection until it has been opened once on this phone.'}</p><button type="button" onClick={() => { setLoading(true); void load() }}>Try again</button></>)

  const now = live(entries).filter(e => venueYmd(e.at, d.tz) === today), cooling = openCooling(entries), day = buildRecord(entries, versions, today, today, today, d.tz)[0], refused = mine.filter(k => k.refused && k.me === d.me.id), waiting = mine.filter(k => k.me === d.me.id && !k.refused).length, others = mine.filter(k => k.me !== d.me.id).length
  const save = async (x: Check): Promise<string | null> => {
    const c: Check = { ...x, site }
    const r = await writeCheck({ me: d.me.id, by: d.me.name, check: c })
    if (r !== 'ok' && r !== 'kept') return r
    if (r === 'ok') setD(v => (v ? { ...v, entries: [...v.entries, { ...c, by: v.me.name, got_at: new Date().toISOString(), source: 'record' }] } : v))
    setMine(allKept()); setOpen(null); setMsg(r === 'ok' ? 'Saved.' : 'Kept on this phone. It is sent when there is a connection.')
    return null
  }
  const ask = (key: string, draft: Draft) => { setMsg(null); setOpen(o => (o?.key === key ? null : { key, draft })) }
  const form = (key: string) => open?.key === key && <CheckForm key={key} draft={open.draft} tz={d.tz} batch={entries} onSave={save} onClose={() => setOpen(null)} />
  const saw = (on: string, name: string, kind: Check['kind']) => now.filter(e => e.kind === kind && (e.on === on || (!e.on && e.name.toLowerCase() === name.toLowerCase())))
  const edit = (k: 'fix' | 'note', r: RecordRow) => { const e = entries.find(x => x.id === r.id)!; ask('edit' + r.id, k === 'note' ? { kind: 'note', name: e.name, about: e.id } : { kind: e.kind, name: e.name, on: e.on, side: e.side, limit: e.limit, step: e.step, batch: e.batch, supplier: e.supplier, at: e.at, fixes: e.id }) }
  return shell(
    <>
      <div className={s.noprint}>
        <h1>Food safety checks</h1>
        <p className={s.soft}>Signed in as {d.me.name}. What you write down has this name on it.</p>
        {old && <p className={s.warn}>No connection. You can keep writing things down: they are kept on this phone.</p>}
        {waiting > 0 && !old && <p className={s.warn}>{waiting} not sent yet.</p>}
        {others > 0 && <p className={s.warn}>{others} on this phone {others === 1 ? 'was' : 'were'} written by somebody else and {others === 1 ? 'is' : 'are'} sent when they sign in here.</p>}
        {refused.map(k => <div key={k.check.id} className={s.form} role="alert"><p><b>{k.check.name || 'A note'} at {venueTime(k.check.at, d.tz)} was not accepted.</b> {k.refused}</p><button type="button" onClick={() => { forgetCheck(k.check.id); setMine(allKept()) }}>I have seen this, take it away</button></div>)}
        <div className={s.tabs} role="group" aria-label="Show">{([['today', 'Today'], ['record', 'The record'], ...(d.me.owner ? [['list', 'What we check']] : [])] as Array<[typeof tab, string]>).map(([k, l]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        {sites.length > 1 && <label style={{ margin: '0 0 12px' }}>Which shop<select value={site ?? ''} onChange={e => pick(e.target.value)}>{sites.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        {msg && <p role="status">{msg}</p>}
      </div>
      {tab === 'list' && d.me.owner && <FoodList key={site} site={site} siteName={sites.find(x => x.id === site)?.name ?? null} current={list} onSaved={versions => { setD({ ...d, versions }); setTab('today'); setMsg('Saved. Today is checked against this list.') }} />}
      {tab === 'record' && <TheRecord first={d} site={site} siteName={sites.find(x => x.id === site)?.name ?? null} waiting={atSite(mine.filter(k => !k.refused).map(k => k.check), site, main).length} />}
      {tab === 'today' && <>
        {!list && <p>{d.me.owner ? 'Nothing is on the list yet. Add your fridges, hot food and cleaning jobs under “What we check”. Cooling, reheating and deliveries can be written down now.' : 'The owner has not set up the list of fridges and cleaning jobs yet. Cooling, reheating and deliveries can be written down now.'}</p>}
        {!!list?.places.length && <><h2>Temperatures</h2>{list.places.map(p => { const had = saw(p.id, p.name, 'temp'), last = had[had.length - 1]; return (
          <div key={p.id}><div className={s.row}><div><b>{p.name}</b> <span className={s.soft}>{limitWords(p.side, p.limit)}</span><p className={last && judge(last)?.ok === false ? s.warn : s.soft}>{last ? `${last.reading}°C at ${venueTime(last.at, d.tz)}, ${last.by}${had.length < p.times ? '. One more today' : ''}` : 'Not written down yet today'}</p></div><button type="button" onClick={() => ask(p.id, { kind: 'temp', on: p.id, name: p.name, side: p.side, limit: p.limit })}>{last ? 'Again' : 'Write down'}</button></div>{form(p.id)}</div>) })}</>}
        {!!list?.tasks.length && <><h2>Cleaning and sanitising</h2>{list.tasks.map(t => { const last = saw(t.id, t.name, 'clean').pop(); return (
          <div key={t.id}><div className={s.row}><div><b>{t.name}</b>{t.every === 'week' && <span className={s.soft}> once a week</span>}<p className={s.soft}>{last ? `Done at ${venueTime(last.at, d.tz)}, ${last.by}` : 'Not written down yet today'}</p></div><button type="button" onClick={() => ask(t.id, { kind: 'clean', on: t.id, name: t.name })}>{last ? 'Again' : 'Done'}</button></div>{form(t.id)}</div>) })}</>}
        <h2>Cooling</h2>
        {cooling.map(c => <div key={c.batch}><div className={s.row}><div><b>{c.food}</b><p className={c.due && Date.parse(c.due) < Date.now() ? s.warn : s.soft}>{c.next === 'to21' ? '21°C' : '5°C'} or colder {c.due ? `by ${venueTime(c.due, d.tz)}` : ''}</p></div><button type="button" onClick={() => ask(c.batch, { kind: 'cooling', name: c.food, step: c.next, batch: c.batch })}>Write down</button></div>{form(c.batch)}</div>)}
        <button type="button" onClick={() => ask('cool', { kind: 'cooling', name: '', step: 'start' })}>Start cooling a food</button>{form('cool')}
        <h2>Reheating and deliveries</h2>
        <div className={s.bar} style={{ margin: '4px 0' }}><button type="button" onClick={() => ask('heat', { kind: 'reheat', name: '' })}>Reheated a food</button><button type="button" onClick={() => ask('came', { kind: 'delivery', name: '' })}>A delivery came</button></div>{form('heat')}{form('came')}
        <h2>Written down today</h2>
        {day?.rows.length ? day.rows.map(r => <div key={r.id}><Row r={r} edit={edit} />{form('edit' + r.id)}</div>) : <p className={s.soft}>Nothing yet.</p>}
        <p className={s.soft} style={{ marginTop: 20 }}>{NOT_A_GUARANTEE}</p>
      </>}
    </>,
  )
}

const longDay = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
/** Any dates, one page to hand over or print. A day with nothing is a day with nothing. */
function TheRecord({ first, site, siteName, waiting }: { first: FoodAnswer; site: string | null; siteName: string | null; waiting: number }) {
  const [span, setSpan] = useState({ from: first.from, to: first.today }), [d, setD] = useState<FoodAnswer | null>(null), [bad, setBad] = useState<string | null>(null)
  useEffect(() => {
    let on = true; setBad(null); setD(null)
    runRead<FoodAnswer>(`/api/food-record?from=${span.from}&to=${span.to}`, { what: 'the record', timeoutMs: 30_000 }).then(j => { if (on) setD(j) }).catch(e => { if (on) setBad((e as Error).message) })
    return () => { on = false }
  }, [span])
  // Only the record prints, and all of it: the page sits in a box that scrolls, which would print its first page and cut the rest.
  useEffect(() => {
    const st = document.createElement('style')
    st.textContent = '@media print{:has(>#food-record),:has(#food-record){display:block!important;position:static!important;height:auto!important;min-height:0!important;max-height:none!important;overflow:visible!important;margin:0!important;padding:0!important;transform:none!important;background:#fff!important}:has(#food-record)>:not(:has(#food-record)):not(#food-record){display:none!important}}'
    document.head.appendChild(st); return () => st.remove()
  }, [])
  const main = d?.sites?.[0]?.id ?? null, days = d ? buildRecord(atSite(d.entries, site, main), atSite(d.versions, site, main), d.from, d.to, d.today, d.tz) : [], gaps = days.reduce((n, x) => n + x.gaps.length, 0), empty = days.filter(x => !x.rows.length && x.date < (d?.today ?? '')).length
  return (
    <section aria-label="The record">
      <div className={`${s.bar} ${s.noprint}`}><label>From<input type="date" value={span.from} max={span.to} onChange={e => e.target.value && setSpan(x => ({ ...x, from: e.target.value }))} /></label><label>To<input type="date" value={span.to} min={span.from} max={first.today} onChange={e => e.target.value && setSpan(x => ({ ...x, to: e.target.value }))} /></label><button type="button" className={s.main} disabled={!d} onClick={() => window.print()}>Print</button></div>
      {bad && <p role="alert" className={s.warn}>{bad}</p>}
      {!d && !bad && <p role="status" className={s.soft}>Loading…</p>}
      {d && <>
        <h1 className={s.only}>Food safety record</h1>
        <p><b>{d.shop.name}{siteName ? `, ${siteName}` : ''}</b>{d.shop.address && !siteName ? `, ${d.shop.address}` : ''}</p>
        <p>{longDay(d.from)} to {longDay(d.to)}. {gaps === 0 ? 'Nothing on the list is missing.' : gaps === 1 ? '1 thing is missing.' : `${gaps} things are missing.`}{empty ? ` Nothing at all was written down on ${empty} ${empty === 1 ? 'day' : 'days'}.` : ''}</p>
        <p className={s.soft}>{NOT_A_GUARANTEE} Printed or shown on {new Date().toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short', timeZone: d.tz })}.</p>
        {waiting > 0 && <p className={s.warn}>{waiting} written on this phone {waiting === 1 ? 'has' : 'have'} not been sent yet and {waiting === 1 ? 'is' : 'are'} not in this record.</p>}
        {days.map(x => <div key={x.date} className={s.day}>
          <h2>{longDay(x.date)}</h2>
          {!x.rows.length && <p>{x.date === d.today ? 'Nothing written down yet today.' : 'Nothing was written down on this day.'}</p>}
          {!x.listed && <p className={s.soft}>No list of checks was in use on this day, so what is missing cannot be said.</p>}
          {x.gaps.map(g => <p key={g} className={s.warn}>Missing. {g}</p>)}
          {x.rows.map(r => <Row key={r.id} r={r} />)}
        </div>)}
      </>}
    </section>
  )
}
