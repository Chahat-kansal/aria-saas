'use client'
/** TEAM-2 — the owner's page for policies (who has read which version), a new person's first days, and recipe sign-off. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { formatAuDate } from '@/lib/date-au'
import { POLICY_MAX, STARTER_TASKS } from '@/lib/staff/team-papers'
import type { ownerPapers } from '@/lib/staff/team-papers-store'
import { Btn, Card, dayOf, FIELD, Label, Note, PageTop, send, Sheet, T, Title } from '@/components/staff-app/ui'

type Data = Awaited<ReturnType<typeof ownerPapers>>
type Act = (body: Record<string, unknown>, said: string) => Promise<string>
const URL = '/api/staff/papers', p = { margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 } as const, muted = { fontSize: 14, color: T.muted, lineHeight: 1.45, margin: '4px 0 0' } as const
const row = (first: boolean) => ({ padding: '12px 0', borderTop: first ? 'none' : '1px solid ' + T.line })

function PolicySheet({ was, drafts, onClose, act }: { was: Data['policies'][number] | null; drafts: Data['drafts']; onClose: () => void; act: Act }) {
  const [title, setTitle] = useState(was?.title ?? ''), [body, setBody] = useState(was?.body ?? ''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const gap = /\{\{\s*[a-z_]+\s*\}\}/.test(body)
  const go = async (b: Record<string, unknown>, said: string) => { setBusy(true); const e = await act(b, said); setBusy(false); if (e) setErr(e); else onClose() }
  return (
    <Sheet title={was ? 'Change this policy' : 'New policy'} onClose={onClose}>
      {!was && drafts.length > 0 && !body && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>{drafts.map(d => <Btn key={d.name} kind="soft" onClick={() => { setTitle(d.name); setBody(d.body) }}>Start from “{d.name}”</Btn>)}</div>}
      <Label text="Name"><input value={title} onChange={e => setTitle(e.target.value.slice(0, 80))} placeholder="Phones on the floor" style={FIELD} /></Label>
      <Label text="What it says"><textarea value={body} onChange={e => setBody(e.target.value.slice(0, POLICY_MAX))} rows={11} style={{ ...FIELD, resize: 'vertical' }} /></Label>
      {gap && <Note tone="warn">There is a gap to fill in, shown in double brackets. Write the real words there.</Note>}
      {was && <p style={muted}>If you change the words, everyone is asked to read it again. The old words and who read them are kept.</p>}
      <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} disabled={title.trim().length < 2 || body.trim().length < 10 || gap} onClick={() => void go({ action: 'policy', id: was?.id ?? null, title, body }, was ? 'Saved. Anyone who has not read these words is asked to.' : 'It is up. Your team is asked to read it.')}>{was ? 'Save' : 'Put it up'}</Btn>
      {was && <Btn kind="warn" style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={() => void go({ action: 'stop_policy', id: was.id }, 'Taken down. The record of who read it is kept.')}>Take it down</Btn>}
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}
function WelcomeSheet({ w, onClose, act }: { w: Data['welcome']; onClose: () => void; act: Act }) {
  const [words, setWords] = useState(w.words), [video, setVideo] = useState(w.video ?? ''), [text, setText] = useState((w.tasks.length ? w.tasks.map(t => t.title) : STARTER_TASKS).join('\n')), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const save = async () => { const left = [...w.tasks], tasks = text.split('\n').map(t => t.trim()).filter(Boolean).slice(0, 15).map(title => { const i = left.findIndex(x => x.title === title); return i < 0 ? { id: crypto.randomUUID(), title: title.slice(0, 120) } : left.splice(i, 1)[0] }); setBusy(true); const e = await act({ action: 'welcome', words, video, tasks }, 'Saved.'); setBusy(false); if (e) setErr(e); else onClose() }
  return (
    <Sheet title="What a new person sees" onClose={onClose}>
      <Label text="A few words from you"><textarea value={words} onChange={e => setWords(e.target.value.slice(0, 1000))} rows={3} placeholder="So glad you are here." style={{ ...FIELD, resize: 'vertical' }} /></Label>
      <Label text="Link to a welcome video (optional)"><input value={video} onChange={e => setVideo(e.target.value.slice(0, 500))} inputMode="url" placeholder="https://" style={FIELD} /></Label>
      <p style={muted}>Film it on your phone, put it on YouTube as unlisted, and paste the link. Anyone with the link can watch it.</p>
      <Label text="First-day jobs they tick off, one on each line"><textarea value={text} onChange={e => setText(e.target.value.slice(0, 2500))} rows={6} style={{ ...FIELD, resize: 'vertical' }} /></Label>
      <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} onClick={() => void save()}>Save</Btn>
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}

export default function OwnerPapers() {
  const [d, setD] = useState<Data | null>(null), [state, setState] = useState<'loading' | 'denied' | 'failed' | 'ok'>('loading'), [said, setSaid] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState('')
  const [sheet, setSheet] = useState<'new' | 'welcome' | Data['policies'][number] | null>(null), [who, setWho] = useState(''), [buddy, setBuddy] = useState(''), [on, setOn] = useState(''), [person, setPerson] = useState(''), [notes, setNotes] = useState<Record<string, string>>({})
  const load = useCallback(async () => { try { const r = await fetch(URL); if ([400, 401, 403].includes(r.status)) { setState('denied'); return } if (!r.ok) throw new Error(); const j = await r.json() as Data; setD(j); setOn(x => x || j.today); setState('ok') } catch { setState(s => (s === 'ok' ? s : 'failed')) } }, [])
  useEffect(() => { void load() }, [load])
  const close = useCallback(() => setSheet(null), [])
  const act: Act = async (body, ok) => { setErr(''); setSaid(''); const r = await send(URL, 'POST', body); if (r.ok) { setSaid(ok); await load() } return r.ok ? '' : r.error }
  const go = async (key: string, body: Record<string, unknown>, ok: string) => { setBusy(key); setErr(await act(body, ok)); setBusy('') }
  if (state === 'denied') return <Card style={{ marginTop: 40 }}><p style={p}>This page is for the owner. Sign in with the owner&apos;s login.</p></Card>
  if (!d) return state === 'failed' ? <Card style={{ marginTop: 40 }}><Note>This page could not be loaded.</Note><Btn style={{ marginTop: 12 }} onClick={() => void load()}>Try again</Btn></Card> : <div aria-busy="true" style={{ height: 200, borderRadius: 18, background: T.line }} />
  const signedFor = d.signed.filter(s => s.staff_id === person)
  return (
    <div>
      <Link href="/staff/setup" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14.5, color: T.muted }}>← Staff app set-up</Link>
      <PageTop title="Policies, first days and recipes" />
      {said && <Note tone="good">{said}</Note>}{err && <Note>{err}</Note>}

      <Title>Policies</Title>
      {!d.policies.length && <Card><p style={p}>Put a policy up once. Everyone is asked to read it in their app, and you see who has. When you change it, they are asked again.</p></Card>}
      {d.policies.map(x => (
        <Card key={x.id} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><span style={{ minWidth: 0 }}><b style={{ fontSize: 16, color: T.ink }}>{x.title}</b><span style={{ display: 'block', ...muted }}>{x.v > 1 ? `Version ${x.v}, changed` : 'Put up'} {dayOf(x.at)}</span></span><Btn kind="plain" style={{ flexShrink: 0 }} onClick={() => setSheet(x)}>Change</Btn></div>
          <p style={{ ...p, marginTop: 10 }}><b>{x.read.length} of {x.read.length + x.waiting.length} have read it.</b></p>
          {x.waiting.length > 0 && <p style={{ ...p, marginTop: 4, color: T.amber }}>Waiting for: {x.waiting.map(w => w.name + (w.no_login ? ' (no staff login yet)' : w.old ? ' (read the old one)' : '')).join(', ')}</p>}
          {x.read.length > 0 && <p style={muted}>Read by: {x.read.map(r => `${r.name}, ${dayOf(r.at)}`).join('; ')}</p>}
        </Card>
      ))}
      <Btn style={{ width: '100%' }} onClick={() => setSheet('new')}>Put up a policy</Btn>
      <p style={{ ...muted, margin: '8px 4px 0' }}>“Read” is a record that they read it, not a signature. For something they must sign, use New starters on the Staff page.</p>

      <Title>First days</Title>
      <Card>
        <p style={p}>Someone new sees your welcome, who their buddy is, and a short list to tick off, for three weeks. Their contract, bank, tax and super are in New starters.</p>
        <Btn kind="plain" style={{ width: '100%', marginTop: 12 }} onClick={() => setSheet('welcome')}>{d.welcome.tasks.length || d.welcome.words ? 'Change what they see' : 'Write what they see'}</Btn>
        {d.starts.map(s => <div key={s.id} style={{ ...row(false), marginTop: 12, paddingBottom: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><span style={p}><b>{s.name}</b>, from {formatAuDate(s.on)}<span style={{ display: 'block', ...muted }}>{s.buddy ? `Buddy: ${s.buddy}. ` : 'No buddy. '}{s.of ? `${s.done} of ${s.of} done` : ''}</span></span><Btn kind="plain" busy={busy === 'end' + s.id} onClick={() => void go('end' + s.id, { action: 'end_start', staff_id: s.id }, 'Their welcome is off.')}>Stop</Btn></div>)}
        <Label text="Who is new?"><select value={who} onChange={e => { setWho(e.target.value); const s = d.team.find(x => x.id === e.target.value)?.start_date; setOn(s && s >= d.today ? s : d.today) }} style={FIELD}><option value="">Choose a person</option>{d.team.map(x => <option key={x.id} value={x.id}>{x.name}{x.has_login ? '' : ' (no staff login yet)'}</option>)}</select></Label>
        {who && <><Label text="Their buddy"><select value={buddy} onChange={e => setBuddy(e.target.value)} style={FIELD}><option value="">Nobody</option>{d.team.filter(x => x.id !== who).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Label>
          <Label text="First day"><input type="date" value={on} onChange={e => setOn(e.target.value)} style={FIELD} /></Label>
          <Btn style={{ width: '100%', marginTop: 14 }} busy={busy === 'start'} disabled={!on} onClick={() => void go('start', { action: 'start', staff_id: who, buddy_id: buddy && buddy !== who ? buddy : null, on }, 'Done. They see it in their app from a week before.').then(() => { setWho(''); setBuddy('') })}>Start their welcome</Btn></>}
      </Card>

      <Title>Recipe sign-off</Title>
      <Card>
        <button type="button" role="switch" aria-checked={d.recipes_on} disabled={busy === 'recipes'} onClick={() => void go('recipes', { action: 'recipes', on: !d.recipes_on }, d.recipes_on ? 'Recipes are hidden from staff.' : 'Staff can now see your recipes.')} style={{ display: 'flex', width: '100%', minHeight: 60, justifyContent: 'space-between', alignItems: 'center', gap: 14, padding: 0, background: 'none', border: 'none', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' }}><span><b style={{ display: 'block', fontSize: 15.5, color: T.ink }}>Show recipes to staff</b><span style={{ fontSize: 14, color: T.muted, lineHeight: 1.4 }}>Every active recipe, with amounts and method. Never costs or prices. Allergens are not shown.</span></span><b style={{ flexShrink: 0, minWidth: 48, textAlign: 'center', padding: '6px 10px', borderRadius: 14, fontSize: 14, background: d.recipes_on ? T.deep : '#e3e9e5', color: d.recipes_on ? '#fff' : T.ink }}>{d.recipes_on ? 'On' : 'Off'}</b></button>
        {d.to_watch.map(r => { const k = r.staff_id + r.recipe_id; return <div key={k} style={row(false)}><p style={p}><b>{r.name}</b> says they can make <b>{r.recipe}</b>. Watch them make it first.</p><Label text="Anything to tell them? (optional)"><input value={notes[k] ?? ''} onChange={e => setNotes(n => ({ ...n, [k]: e.target.value.slice(0, 300) }))} style={FIELD} /></Label><div style={{ display: 'flex', gap: 10, marginTop: 10 }}><Btn busy={busy === 'y' + k} onClick={() => void go('y' + k, { action: 'sign_off', staff_id: r.staff_id, recipe_id: r.recipe_id, yes: true, words: notes[k] ?? '' }, `${r.name} is signed off on ${r.recipe}.`)}>Sign off</Btn><Btn kind="plain" busy={busy === 'n' + k} onClick={() => void go('n' + k, { action: 'sign_off', staff_id: r.staff_id, recipe_id: r.recipe_id, yes: false, words: notes[k] ?? '' }, 'They are asked to have another go.')}>Not yet</Btn></div></div> })}
        {d.recipes_on && !d.to_watch.length && <p style={{ ...muted, marginTop: 10 }}>Nobody is waiting for you to watch.</p>}
        {d.recipes.length ? <><Label text="See or change what someone is signed off on"><select value={person} onChange={e => setPerson(e.target.value)} style={FIELD}><option value="">Choose a person</option>{d.team.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Label>
          {person && <p style={{ ...p, marginTop: 10 }}><b>{d.recipes.filter(r => signedFor.some(s => s.recipe_id === r.id)).length} of {d.recipes.length} signed off.</b></p>}
          {person && d.recipes.map((r, i) => { const s = signedFor.find(x => x.recipe_id === r.id), k = 'm' + person + r.id; return <div key={r.id} style={{ ...row(i === 0), display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><span style={p}>{r.name}<span style={{ display: 'block', ...muted }}>{s ? `Signed off${s.on ? ' ' + dayOf(s.on) : ''}` : 'Not signed off'}</span></span><Btn kind="plain" style={{ flexShrink: 0 }} busy={busy === k} onClick={() => void go(k, { action: 'sign_off', staff_id: person, recipe_id: r.id, yes: !s, words: '' }, 'Saved.')}>{s ? 'Undo' : 'Sign off'}</Btn></div> })}</> : <p style={{ ...muted, marginTop: 10 }}>You have no recipes yet. Add them under Recipes on your dashboard.</p>}
      </Card>
      {sheet === 'welcome' ? <WelcomeSheet w={d.welcome} onClose={close} act={act} /> : sheet && <PolicySheet was={sheet === 'new' ? null : sheet} drafts={d.drafts} onClose={close} act={act} />}
    </div>
  )
}
