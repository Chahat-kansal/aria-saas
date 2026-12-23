'use client'
/** TEAM-2 — the owner's job lists, clock rules and clock questions, on /staff/setup. */
import { useCallback, useEffect, useState } from 'react'
import { EARLY_CHOICES, MOST_QUESTIONS, questionProblem, type ClockQuestion, type ClockRules } from '@/lib/staff/clock-rules'
import { MOST_ITEMS, MOST_LISTS, WHEN_WORDS, type JobList, type ListDay, type ListWhen } from '@/lib/staff/job-lists'
import { Btn, Card, dayWords, FIELD, Group, Label, Note, send, Sheet, T, Title } from './ui'

interface Data { rules: ClockRules; lists: JobList[]; rest_hours: number | null; progress: Array<{ date: string; lists: ListDay[] }> }
const URL = '/api/staff/work-rules', small = { fontSize: 14, color: T.muted, lineHeight: 1.45, margin: '4px 0 0' } as const
// A start to edit, not a rule: every line can be changed or removed.
const START: Record<ListWhen, string[]> = {
  open: ['Lights, music and signs on', 'Count the till', 'Check the fridges are cold', 'Unlock the front door'],
  close: ['Wipe down and sweep', 'Take the rubbish out', 'Count the till', 'Lock the back door', 'Lights off and alarm on'],
  every: ['Read the handover'],
}
const line = (first: boolean) => ({ padding: '12px 0', borderTop: first ? 'none' : '1px solid ' + T.line, fontSize: 15, color: T.ink, lineHeight: 1.45 })
const pick = (on: boolean) => ({ minHeight: 48, borderRadius: 12, padding: '0 14px', fontSize: 15, fontFamily: 'inherit', cursor: 'pointer', background: on ? T.deep : '#fff', color: on ? '#fff' : T.ink, border: '1px solid ' + (on ? T.deep : '#cfd9d3') })

function Toggle({ on, label, sub, busy, onChange }: { on: boolean; label: string; sub: string; busy: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} disabled={busy} onClick={() => onChange(!on)} style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 14, minHeight: 60, padding: '12px 0', background: 'none', border: 'none', borderTop: '1px solid ' + T.line, textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' }}><span><b style={{ display: 'block', fontSize: 15.5, fontWeight: 600, color: T.ink }}>{label}</b><span style={{ fontSize: 14, color: T.muted, lineHeight: 1.4 }}>{sub}</span></span><b style={{ flexShrink: 0, minWidth: 48, textAlign: 'center', padding: '6px 10px', borderRadius: 14, fontSize: 14, background: on ? T.deep : '#e3e9e5', color: on ? '#fff' : T.ink }}>{on ? 'On' : 'Off'}</b></button>
}

function ListSheet({ l, onClose, onSave, onRemove }: { l: JobList; onClose: () => void; onSave: (l: JobList) => Promise<string>; onRemove: (() => Promise<string>) | null }) {
  const [name, setName] = useState(l.name), [when, setWhen] = useState<ListWhen>(l.when), [text, setText] = useState(l.items.map(i => i.title).join('\n')), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const titles = text.split('\n').map(t => t.trim()).filter(Boolean)
  // A job keeps its id while its words are the same, so a list edited mid-shift keeps the ticks already made.
  const save = async () => { const left = [...l.items]; setBusy(true); setErr(await onSave({ ...l, name: name.trim(), when, items: titles.map(title => { const i = left.findIndex(x => x.title === title); return i < 0 ? { id: crypto.randomUUID(), title } : left.splice(i, 1)[0] }) })); setBusy(false) }
  return (
    <Sheet title={onRemove ? l.name : 'New job list'} onClose={onClose}>
      <Label text="Name"><input value={name} onChange={e => setName(e.target.value.slice(0, 40))} style={FIELD} /></Label>
      <Group text="Who does it?"><div style={{ display: 'grid', gap: 8 }}>{(Object.keys(WHEN_WORDS) as ListWhen[]).map(w => <button type="button" key={w} aria-pressed={when === w} onClick={() => { setWhen(w); if (!onRemove && text === START[when].join('\n')) setText(START[w].join('\n')) }} style={pick(when === w)}>{WHEN_WORDS[w]}</button>)}</div></Group>
      <Label text="Jobs, one on each line"><textarea value={text} onChange={e => setText(e.target.value.slice(0, 3000))} rows={8} style={{ ...FIELD, resize: 'vertical' }} /></Label>
      {titles.length > MOST_ITEMS && <Note tone="warn">A list can have up to {MOST_ITEMS} jobs.</Note>}
      <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} disabled={!name.trim() || !titles.length || titles.length > MOST_ITEMS} onClick={() => void save()}>Save the list</Btn>
      {onRemove && <Btn kind="warn" style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={async () => { setBusy(true); setErr(await onRemove()); setBusy(false) }}>Remove this list</Btn>}
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}

export function WorkRules() {
  const [d, setD] = useState<Data | null>(null), [bad, setBad] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [edit, setEdit] = useState<{ l: JobList; fresh: boolean } | null>(null), [q, setQ] = useState(''), [at, setAt] = useState<'ask_in' | 'ask_out'>('ask_out'), [ok, setOk] = useState<'yes' | 'no'>('yes')
  const load = useCallback(async () => { try { const r = await fetch(URL); if (!r.ok) throw new Error(); setD(await r.json() as Data); setBad(false) } catch { setBad(true) } }, [])
  useEffect(() => { void load() }, [load])
  const close = useCallback(() => setEdit(null), [])
  if (!d) return bad ? <Card style={{ marginTop: 20 }}><p style={{ margin: 0, fontSize: 15, color: T.ink }}>Job lists and clock rules could not be loaded.</p><Btn kind="plain" style={{ marginTop: 10 }} onClick={() => void load()}>Try again</Btn></Card> : null
  const patch = async (body: { rules?: Partial<ClockRules>; lists?: JobList[] }): Promise<string> => { setBusy(true); setErr(''); const r = await send(URL, 'PATCH', body); setBusy(false); if (r.ok) await load(); return r.ok ? '' : r.error }
  const rule = async (rules: Partial<ClockRules>) => setErr(await patch({ rules }))
  const add = async () => { const why = questionProblem(q); if (why) { setErr(why); return } const e = await patch({ rules: { [at]: [...d.rules[at], { id: crypto.randomUUID(), text: q.trim(), ok }] } }); setErr(e); if (!e) setQ('') }
  const asked: Array<[ClockQuestion, 'ask_in' | 'ask_out']> = [...d.rules.ask_in.map(x => [x, 'ask_in'] as [ClockQuestion, 'ask_in']), ...d.rules.ask_out.map(x => [x, 'ask_out'] as [ClockQuestion, 'ask_out'])]
  const went = d.progress.filter(p => p.lists.length)
  return (
    <>
      <Title>Job lists</Title>
      <Card>
        <p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>Write a list once. It appears on the right person&apos;s shift every day, and they tick it off on their phone.</p>
        {d.lists.map(l => <div key={l.id} style={{ ...line(false), display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 10, paddingBottom: 0 }}><span><b>{l.name}</b><span style={{ display: 'block', fontSize: 14, color: T.muted }}>{WHEN_WORDS[l.when]}, {l.items.length} {l.items.length === 1 ? 'job' : 'jobs'}</span></span><Btn kind="plain" onClick={() => setEdit({ l, fresh: false })}>Edit</Btn></div>)}
        {d.lists.length < MOST_LISTS && <Btn style={{ width: '100%', marginTop: 14 }} kind={d.lists.length ? 'plain' : 'main'} onClick={() => { const when: ListWhen = d.lists.some(l => l.when === 'open') ? 'close' : 'open'; setEdit({ fresh: true, l: { id: crypto.randomUUID(), name: when === 'open' ? 'Opening' : 'Closing', when, items: START[when].map(title => ({ id: crypto.randomUUID(), title })) } }) }}>Add a list</Btn>}
      </Card>
      {went.map((p, i) => <Card key={p.date} style={{ marginTop: 10, padding: '4px 16px' }}>{p.lists.map((l, j) => <p key={l.list_id + j} style={{ ...line(j === 0), margin: 0 }}><b>{l.name}, {i === 0 && p.date === d.progress[0].date ? 'today' : dayWords(p.date)}.</b> {l.who}: {l.done} of {l.of} done.{l.left.length > 0 && l.done > 0 && <span style={{ display: 'block', color: T.muted, fontSize: 14 }}>Not ticked: {l.left.join(', ')}</span>}</p>)}</Card>)}

      <Title>Rules at the clock</Title>
      <Card>
        <p style={{ margin: '0 0 10px', fontSize: 15, color: T.ink, lineHeight: 1.5 }}>All off unless you choose them. Nobody is locked out: the clock tells them the rule, and someone who has to work says why. You see it on their timesheet. Hours worked still have to be paid.</p>
        <Group text="How early can people clock in before a shift?"><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><button type="button" aria-pressed={d.rules.early_minutes === null} disabled={busy} onClick={() => void rule({ early_minutes: null })} style={pick(d.rules.early_minutes === null)}>Any time</button>{EARLY_CHOICES.map(m => <button type="button" key={m} aria-pressed={d.rules.early_minutes === m} disabled={busy} onClick={() => void rule({ early_minutes: m })} style={pick(d.rules.early_minutes === m)}>{m ? `${m} min` : 'Not early'}</button>)}</div></Group>
        <div style={{ height: 14 }} />
        <Toggle on={d.rules.rest} busy={busy} label="Short night" sub={d.rest_hours ? `Speaks up when someone starts less than ${d.rest_hours} hours after they finished the day before. That is the award’s figure; it may not cover casuals.` : 'Aria could not read the hours off your award asks for, so this would say nothing.'} onChange={v => void rule({ rest: v })} />
        <Toggle on={d.rules.full_break} busy={busy} label="Full break" sub="Speaks up when someone comes back before their rostered break is over." onChange={v => void rule({ full_break: v })} />
      </Card>

      <Title>Questions at the clock</Title>
      <Card>
        {asked.map(([x, k], i) => <div key={x.id} style={{ ...line(i === 0), display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}><span>{x.text}<span style={{ display: 'block', fontSize: 14, color: T.muted }}>{k === 'ask_in' ? 'At clock in' : 'At clock out'}. You hear about a {x.ok === 'yes' ? 'no' : 'yes'}.</span></span><Btn kind="plain" disabled={busy} onClick={() => void rule({ [k]: d.rules[k].filter(y => y.id !== x.id) })}>Remove</Btn></div>)}
        <Label text="Ask your own yes or no question"><input value={q} onChange={e => setQ(e.target.value.slice(0, 120))} placeholder="Did you get your break?" style={FIELD} /></Label>
        <Group text="When?"><div style={{ display: 'flex', gap: 8 }}>{(['ask_in', 'ask_out'] as const).map(k => <button type="button" key={k} aria-pressed={at === k} onClick={() => setAt(k)} style={{ ...pick(at === k), flex: 1 }}>{k === 'ask_in' ? 'Clock in' : 'Clock out'}</button>)}</div></Group>
        <Group text="Which answer do you want to hear about?"><div style={{ display: 'flex', gap: 8 }}>{(['no', 'yes'] as const).map(k => <button type="button" key={k} aria-pressed={ok !== k} onClick={() => setOk(k === 'no' ? 'yes' : 'no')} style={{ ...pick(ok !== k), flex: 1 }}>{k === 'no' ? 'A no' : 'A yes'}</button>)}</div></Group>
        <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} disabled={q.trim().length < 5 || d.rules[at].length >= MOST_QUESTIONS} onClick={() => void add()}>Ask it</Btn>
        {d.rules[at].length >= MOST_QUESTIONS && <p style={small}>{MOST_QUESTIONS} is the most at one tap.</p>}
        <p style={small}>Nothing about anyone&apos;s health: Aria does not keep it.</p>
        {err && <Note>{err}</Note>}
      </Card>
      {edit && <ListSheet l={edit.l} onClose={close} onSave={async l => { const e = await patch({ lists: edit.fresh ? [...d.lists, l] : d.lists.map(x => (x.id === l.id ? l : x)) }); if (!e) setEdit(null); return e }} onRemove={edit.fresh ? null : async () => { const e = await patch({ lists: d.lists.filter(x => x.id !== edit.l.id) }); if (!e) setEdit(null); return e }} />}
    </>
  )
}
