'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/** TEAM-3 — staff reports: seven ready ones, a builder for anything else, saved, downloaded, or emailed to yourself. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { formatAuDate } from '@/lib/date-au'
import { cellWords, type Dataset, type Filter, type Op, type PeriodKind, type ReportDef, type Result, type SavedReport } from '@/lib/staff/report-builder'
import { btn, C, card, field, lab, para, row, send } from '@/components/staff/hr-ui'

interface Schedule { id: string; report_id: string; frequency: string; day: number }
interface Data { datasets: Dataset[]; periods: Record<PeriodKind, string>; ops: Record<Op, string>; ready: SavedReport[]; saved: SavedReport[]; schedules: Schedule[]; email: string | null }
interface Out { result: Result; notes: string[]; period: { from: string; to: string } | null }
const API = '/api/staff/reports/builder', DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], SHOWN = 200

export default function StaffReportsPage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [cur, setCur] = useState<SavedReport | null>(null), [edit, setEdit] = useState(false), [out, setOut] = useState<Out | null>(null), [busy, setBusy] = useState(false), [mail, setMail] = useState(false)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>(API, { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  const run = async (def: ReportDef) => { setBusy(true); setOut(null); const r = await send(API, 'POST', { action: 'run', def }); setBusy(false); if (r) setOut(r as unknown as Out) }
  const open = (r: SavedReport, building = false) => { setCur(r); setEdit(building); setMail(false); setOut(null); window.scrollTo(0, 0); if (!building) void run(r.def) }
  const file = async () => {
    if (!cur) return
    setBusy(true); const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'file', def: cur.def, name: cur.name }) }).catch(() => null); setBusy(false)
    if (!r?.ok) return
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = cur.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }
  const ready = d && d !== 'failed' ? d : null, isReady = !!ready?.ready.some(r => r.id === cur?.id), sched = ready?.schedules.find(s => s.report_id === cur?.id)
  const save = async (r: SavedReport) => { setBusy(true); const x = await send(API, 'POST', { action: 'save', ...(ready?.saved.some(s => s.id === r.id) ? { id: r.id } : {}), name: r.name, def: r.def }); setBusy(false); if (x) { await load(); open({ ...r, id: String(x.id) }) } }
  const item = (r: SavedReport) => <button key={r.id} type="button" onClick={() => open(r)} style={{ ...card, width: '100%', minHeight: 52, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 8, padding: '8px 14px', color: C.text, fontFamily: 'inherit', fontSize: 15, fontWeight: 600, textAlign: 'left', cursor: 'pointer' }}><span>{r.name}{ready?.schedules.some(s => s.report_id === r.id) ? <span style={{ display: 'block', fontSize: 14, fontWeight: 400, color: C.muted }}>Emailed to you {ready.schedules.find(s => s.report_id === r.id)!.frequency}</span> : null}</span><span aria-hidden style={{ color: C.muted }}>›</span></button>
  return (
    <div style={{ padding: '20px 16px', maxWidth: 980, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '10px 0' }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 10px' }}>{cur ? cur.name || 'New report' : 'Staff reports'}</h1>
      {d === 'failed' && <p style={para}>This could not be loaded. Reload the page.</p>}
      {!d && <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />}
      {ready && !cur && <>
        <p style={para}>Every figure is read from your records when you open it. What is not on record says so.</p>
        {ready.ready.map(item)}
        {ready.saved.length > 0 && <><h2 style={{ fontSize: 16, fontWeight: 700, margin: '18px 0 8px' }}>Yours</h2>{ready.saved.map(item)}</>}
        <button type="button" style={{ ...btn(true), marginTop: 8 }} onClick={() => open({ id: '', name: '', def: { dataset: 'shifts', fields: ['date', 'person', 'hours', 'wages'], filters: [], group_by: null, sort: null, period: { kind: 'last_week' } } }, true)}>Build a report</button>
      </>}
      {ready && cur && <>
        <div style={row}><button type="button" style={btn()} onClick={() => { setCur(null); setOut(null) }}>All reports</button>{!edit && <><button type="button" style={btn()} onClick={() => { setEdit(true); if (isReady) setCur({ ...cur, id: '', name: cur.name + ', mine' }) }}>Change it</button><button type="button" disabled={busy || !out?.result.rows.length} style={btn()} onClick={() => void file()}>Download</button>{cur.id && <button type="button" aria-expanded={mail} style={btn(mail)} onClick={() => setMail(!mail)}>{sched ? 'Emailed ' + sched.frequency : 'Email it to me'}</button>}</>}</div>
        {!edit && <label style={{ ...lab, maxWidth: 260, display: ready.datasets.find(x => x.id === cur.def.dataset)?.dated ? 'block' : 'none' }}>Dates<select value={cur.def.period.kind} disabled={busy} onChange={e => { const def = { ...cur.def, period: { ...cur.def.period, kind: e.target.value as PeriodKind } }; setCur({ ...cur, def }); void run(def) }} style={field}>{Object.entries(ready.periods).filter(([k]) => k !== 'custom' || cur.def.period.kind === 'custom').map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>}
        {mail && cur.id && <Mail covers={ready.datasets.find(x => x.id === cur.def.dataset)?.dated ? ready.periods[[...ready.ready, ...ready.saved].find(r => r.id === cur.id)?.def.period.kind ?? 'last_week'] : null} email={ready.email} s={sched} busy={busy} set={async (frequency, day) => { setBusy(true); const ok = await send(API, 'POST', { action: 'schedule', id: cur.id, frequency, day }); setBusy(false); if (ok) { await load(); setMail(false) } }} />}
        {edit && <Builder key={cur.id} d={ready} r={cur} busy={busy} preview={def => void run(def)} save={r => void save(r)} drop={cur.id ? async () => { setBusy(true); const ok = await send(API, 'POST', { action: 'drop', id: cur.id }); setBusy(false); if (ok) { await load(); setCur(null) } } : null} />}
        {busy && !out && <div aria-busy="true" aria-label="Working it out" style={{ height: 160, borderRadius: 12, background: C.card, marginTop: 14 }} />}
        {out && <Table o={out} />}
      </>}
    </div>
  )
}

function Table({ o }: { o: Out }) {
  const { columns: cols, rows, totals, count } = o.result, num = (i: number) => !['text', 'date'].includes(cols[i].type)
  const th: React.CSSProperties = { padding: '8px 10px', fontSize: 14, color: C.muted, fontWeight: 600, whiteSpace: 'nowrap', borderBottom: '1px solid rgba(127,127,127,.35)' }, td: React.CSSProperties = { padding: '9px 10px', fontSize: 14.5, borderBottom: '1px solid ' + C.line, verticalAlign: 'top' }
  return <section aria-label="Report" style={{ marginTop: 14 }}>
    <p style={para}>{o.period ? `${formatAuDate(o.period.from)} to ${formatAuDate(o.period.to)}. ` : 'As it stands today. '}{count} {count === 1 ? 'record' : 'records'}.</p>
    {rows.length ? <div tabIndex={0} role="region" aria-label="Report table, scrolls sideways" style={{ overflowX: 'auto', background: C.card, border: '1px solid ' + C.line, borderRadius: 14 }}><table style={{ borderCollapse: 'collapse', width: '100%' }}><thead><tr>{cols.map((c, i) => <th key={c.id} style={{ ...th, textAlign: num(i) ? 'right' : 'left' }}>{c.label}</th>)}</tr></thead>
      <tbody>{rows.slice(0, SHOWN).map((r, k) => <tr key={k}>{r.map((c, i) => <td key={i} style={{ ...td, textAlign: num(i) ? 'right' : 'left', color: c.v === null ? C.muted : C.text, minWidth: cols[i].id === 'look' ? 220 : undefined, fontVariantNumeric: 'tabular-nums' }}>{cellWords(c, cols[i])}</td>)}</tr>)}</tbody>
      {totals && <tfoot><tr>{totals.map((c, i) => <td key={i} style={{ ...td, textAlign: num(i) ? 'right' : 'left', fontWeight: 700 }}>{cols[i].agg || cols[i].derived ? cellWords(c, cols[i]) : i === 0 ? 'Total' : ''}</td>)}</tr></tfoot>}</table></div> : <p style={{ ...card, fontSize: 15 }}>Nothing on record for this.</p>}
    {rows.length > SHOWN && <p style={para}>The first {SHOWN} of {rows.length} lines. Download it for all of them.</p>}
    {o.notes.map(n => <p key={n} style={para}>{n}</p>)}
  </section>
}

function Mail({ covers, email, s, busy, set }: { covers: string | null; email: string | null; s?: Schedule; busy: boolean; set: (f: 'weekly' | 'monthly' | null, day: number) => void }) {
  const [f, setF] = useState(s?.frequency ?? 'weekly'), [day, setDay] = useState(String(s?.day ?? 1))
  return <section style={{ ...card, marginTop: 12 }}><p style={{ ...para, margin: 0 }}>{email ? `Goes to ${email} in the evening, with that day’s figures and a spreadsheet. ${covers ? `It covers: ${covers.toLowerCase()}. ` : ''}Only to you, because it can hold wages.` : 'Your login has no email address, so this cannot be sent.'}</p>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label style={lab}>How often<select value={f} onChange={e => setF(e.target.value)} style={field}><option value="weekly">Every week</option><option value="monthly">About once a month</option></select></label><label style={lab}>On<select value={day} onChange={e => setDay(e.target.value)} style={field}>{DAYS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select></label></div>
    <div style={row}><button type="button" disabled={busy || !email} style={btn(true)} onClick={() => set(f === 'monthly' ? 'monthly' : 'weekly', Number(day))}>{s ? 'Save' : 'Start emailing it'}</button>{s && <button type="button" disabled={busy} style={btn()} onClick={() => set(null, 1)}>Stop emailing it</button>}</div></section>
}

function Builder({ d, r, busy, preview, save, drop }: { d: Data; r: SavedReport; busy: boolean; preview: (def: ReportDef) => void; save: (r: SavedReport) => void; drop: (() => Promise<void>) | null }) {
  const [name, setName] = useState(r.name), [def, setDef] = useState(r.def), set = d.datasets.find(x => x.id === def.dataset)!, put = (p: Partial<ReportDef>) => setDef(v => ({ ...v, ...p }))
  const groups = set.fields.filter(f => !f.agg && !f.derived), filter = (i: number, p: Partial<Filter>) => put({ filters: def.filters.map((f, k) => (k === i ? { ...f, ...p } : f)) })
  const flip = (id: string, on: boolean) => put({ fields: set.fields.map(f => f.id).filter(x => (x === id ? on : def.fields.includes(x))) })
  return <section aria-label="Build a report" style={{ ...card, marginTop: 12 }}>
    <label style={{ ...lab, marginTop: 0 }}>Look at<select value={def.dataset} onChange={e => { const n = d.datasets.find(x => x.id === e.target.value)!; setDef({ dataset: n.id, fields: n.fields.slice(0, 5).map(f => f.id), filters: [], group_by: null, sort: null, period: def.period }) }} style={field}>{d.datasets.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label><p style={para}>{set.what}</p>
    {set.dated && <><label style={lab}>Dates<select value={def.period.kind} onChange={e => put({ period: { ...def.period, kind: e.target.value as PeriodKind } })} style={field}>{Object.entries(d.periods).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>{def.period.kind === 'custom' && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label style={lab}>From<input type="date" value={def.period.from ?? ''} onChange={e => put({ period: { ...def.period, from: e.target.value } })} style={field} /></label><label style={lab}>To<input type="date" value={def.period.to ?? ''} onChange={e => put({ period: { ...def.period, to: e.target.value } })} style={field} /></label></div>}</>}
    <fieldset style={{ border: 'none', padding: 0, margin: '12px 0 0' }}><legend style={{ fontSize: 14, color: C.muted, padding: 0 }}>Columns</legend><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>{set.fields.map(f => <label key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 9, minHeight: 44, fontSize: 15, cursor: 'pointer' }}><input type="checkbox" checked={def.fields.includes(f.id)} onChange={e => flip(f.id, e.target.checked)} style={{ width: 22, height: 22, accentColor: '#2D5240', flexShrink: 0 }} />{f.label}</label>)}</div></fieldset>
    <label style={lab}>Add up by<select value={def.group_by ?? ''} onChange={e => put({ group_by: e.target.value || null })} style={field}><option value="">Do not add up: one line each</option>{groups.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
    <label style={lab}>Order by<select value={def.sort ? def.sort.field + (def.sort.desc ? '|d' : '|a') : ''} onChange={e => { const [f, o] = e.target.value.split('|'); put({ sort: f ? { field: f, desc: o === 'd' } : null }) }} style={field}><option value="">As it comes</option>{set.fields.filter(f => def.fields.includes(f.id) || f.id === def.group_by).flatMap(f => [<option key={f.id + 'a'} value={f.id + '|a'}>{f.label}, lowest first</option>, <option key={f.id + 'd'} value={f.id + '|d'}>{f.label}, highest first</option>])}</select></label>
    <p style={{ ...lab, marginBottom: 0 }}>Only show rows where</p>
    {def.filters.map((f, i) => { const type = set.fields.find(x => x.id === f.field)?.type, noValue = f.op === 'known' || f.op === 'unknown'; return <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 6 }}><select aria-label="Column" value={f.field} onChange={e => filter(i, { field: e.target.value })} style={field}>{set.fields.filter(x => !x.derived).map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select><select aria-label="Test" value={f.op} onChange={e => filter(i, { op: e.target.value as Op })} style={field}>{Object.entries(d.ops).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>{!noValue && <input aria-label="Value" type={type === 'date' ? 'date' : 'text'} value={f.value} placeholder={type === 'money' ? 'Dollars' : ''} onChange={e => filter(i, { value: e.target.value })} style={field} />}<button type="button" style={{ ...btn(), marginTop: 5 }} onClick={() => put({ filters: def.filters.filter((_, k) => k !== i) })}>Remove</button></div> })}
    {def.filters.length < 6 && <button type="button" style={{ ...btn(), marginTop: 8 }} onClick={() => put({ filters: [...def.filters, { field: set.fields[0].id, op: 'is', value: '' }] })}>Add a rule</button>}
    <label style={{ ...lab, marginTop: 16 }}>Name<input value={name} maxLength={80} onChange={e => setName(e.target.value)} style={field} /></label>
    <div style={row}><button type="button" disabled={busy || !def.fields.length} style={btn()} onClick={() => preview(def)}>See it</button><button type="button" disabled={busy || name.trim().length < 2 || !def.fields.length} style={{ ...btn(true), opacity: name.trim().length < 2 ? 0.55 : 1 }} onClick={() => save({ id: r.id, name: name.trim(), def })}>Save this report</button>{drop && <button type="button" disabled={busy} style={btn()} onClick={() => void drop()}>Take it off my list</button>}</div>
  </section>
}
