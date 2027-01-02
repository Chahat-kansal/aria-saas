'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/** TEAM-3 — the shop handbook: write it once, see who has read it, and ask someone for a paper. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { btn, C, card, field, lab, para, row, send, Tabs } from '@/components/staff/hr-ui'

interface P { id: string; title: string; body: string; must_read: boolean; on: boolean; v: number; updated_at: string; read: Array<{ name: string; at: string; earlier: boolean }>; waiting: string[]; no_login: string[]; past?: Array<{ title: string; body: string; at: string }> }
interface Data { questions?: Array<{ id: string; q: string; name: string; at: string }>; types: Record<string, string>; people: Array<{ id: string; name: string }>; pages: P[]; drafts: Array<{ name: string; body: string }>; asks: Array<{ id: string; name: string; what: string; asked_at: string; brought: boolean }> }
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
const line: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15, cursor: 'pointer' }, tick: React.CSSProperties = { width: 22, height: 22, accentColor: '#2D5240', flexShrink: 0 }

export default function HandbookPage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [tab, setTab] = useState('pages'), [busy, setBusy] = useState(false), [edit, setEdit] = useState<string | null>(null)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>('/api/staff/handbook', { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  const act = async (b: Record<string, unknown>) => { setBusy(true); const r = await send('/api/staff/handbook', 'POST', b); setBusy(false); if (r) { setEdit(null); await load() } return !!r }
  return (
    <div style={{ padding: '20px 16px', maxWidth: 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '10px 0' }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 10px' }}>Handbook</h1>
      <Tabs on={tab} pick={setTab} tabs={[['pages', 'Pages'], ['asks', 'Ask for a paper']]} />
      {d === 'failed' && <p style={para}>This could not be loaded. Reload the page.</p>}
      {!d && <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />}
      {d && d !== 'failed' && tab === 'pages' && <>
        <p style={para}>How you do things, in your words: opening, uniform, phones, who to call. Staff read it in their app under More, Handbook. “Read” is a record that they read it, not a signature. For something they must sign, use New starters.</p>
        {!!d.questions?.length && <section style={card} aria-label="Asked by your team"><b style={{ fontSize: 16 }}>Your team asked, and it is not written down</b>
          {d.questions.map(x => <div key={x.id} style={{ borderTop: '1px solid ' + C.line, padding: '10px 0 2px', marginTop: 10 }}><p style={{ ...para, color: C.text, margin: 0 }}>“{x.q}”</p><p style={{ ...para, margin: '2px 0 0' }}>{x.name}, {day(x.at)}</p>
            {edit === 'q' + x.id ? <Edit p={null} title={x.q} drafts={[]} busy={busy} save={async b => (await act(b)) && act({ action: 'question_done', id: x.id })} close={() => setEdit(null)} />
              : <div style={row}><button type="button" style={btn(true)} onClick={() => setEdit('q' + x.id)}>Write the page</button><button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'question_done', id: x.id })}>Done, take it off</button></div>}</div>)}</section>}
        {d.pages.map(p => edit === p.id ? <Edit key={p.id} p={p} drafts={[]} busy={busy} save={act} close={() => setEdit(null)} /> : <section key={p.id} aria-label={p.title} style={card}>
          <b style={{ fontSize: 16 }}>{p.title}</b><p style={para}>{p.on ? 'On' : 'Off, staff can’t see it'}. Last changed {day(p.updated_at)}. {p.on && `${p.read.length} of ${p.read.length + p.waiting.length} have read it${p.must_read ? '' : ' (they don’t have to)'}.`}</p>
          {p.on && p.must_read && p.waiting.length > 0 && <p style={{ ...para, color: C.text }}>Still to read: {p.waiting.map(n => (p.no_login.includes(n) ? `${n} (no staff login yet)` : n)).join(', ')}.</p>}
          {p.read.length > 0 && <details><summary style={{ ...line, color: C.muted }}>Who has read it</summary>{p.read.map(x => <p key={x.name} style={para}>{x.name}, {day(x.at)}{x.earlier ? ', before a small fix to the words' : ''}</p>)}</details>}
          {(p.past ?? []).length > 0 && <details><summary style={{ ...line, color: C.muted }}>Earlier words</summary>{[...p.past!].reverse().map((w, i) => <div key={w.at + i} style={{ borderTop: '1px solid ' + C.line, padding: '8px 0' }}><p style={{ ...para, margin: 0 }}><b>{w.title}</b>, from {day(w.at)}</p><p style={{ ...para, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{w.body}</p></div>)}</details>}
          <div style={row}><button type="button" style={btn()} onClick={() => setEdit(p.id)}>Change</button></div>
        </section>)}
        {edit === 'new' ? <Edit p={null} drafts={d.drafts} busy={busy} save={act} close={() => setEdit(null)} /> : <button type="button" style={btn(true)} onClick={() => setEdit('new')}>Write a page</button>}
      </>}
      {d && d !== 'failed' && tab === 'asks' && <><AskFor d={d} busy={busy} act={act} />
        {d.asks.map(a => <section key={a.id} style={{ ...card, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}><span style={{ fontSize: 15 }}><b>{a.name}</b>: {a.what}<span style={{ display: 'block', fontSize: 14, color: a.brought ? C.muted : C.amber }}>{a.brought ? 'Added. Check it on their page' : `Asked ${day(a.asked_at)}, not added yet`}</span></span>{!a.brought && <button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'cancel_ask', id: a.id })}>Not needed</button>}</section>)}
        {!d.asks.length && <p style={para}>You have not asked anyone for anything.</p>}</>}
    </div>
  )
}
function Edit({ p, title: start, drafts, busy, save, close }: { p: P | null; /** A name to start from. */ title?: string; drafts: Data['drafts']; busy: boolean; save: (b: Record<string, unknown>) => Promise<boolean>; close: () => void }) {
  const [title, setTitle] = useState(p?.title ?? (start ? start.slice(0, 120) : '')), [body, setBody] = useState(p?.body ?? ''), [must, setMust] = useState(p?.must_read ?? true), [on, setOn] = useState(p?.on ?? true), [again, setAgain] = useState(true)
  const moved = !!p && (title.trim() !== p.title || body.trim() !== p.body), gap = /\{\{\s*[a-z_]+\s*\}\}/i.test(title + body), bad = title.trim().length < 2 || body.trim().length < 2 || gap
  const box = (v: boolean, set: (b: boolean) => void, text: string) => <label style={line}><input type="checkbox" checked={v} onChange={e => set(e.target.checked)} style={tick} />{text}</label>
  return <section style={card}>
    {!body && drafts.length > 0 && <div style={{ ...row, marginTop: 0, marginBottom: 10 }}>{drafts.map(t => <button key={t.name} type="button" style={btn()} onClick={() => { setTitle(t.name); setBody(t.body) }}>Start from “{t.name}”</button>)}</div>}
    <label style={{ ...lab, marginTop: 0 }}>Page name<input value={title} maxLength={120} placeholder="Opening the shop" onChange={e => setTitle(e.target.value)} style={field} /></label>
    <label style={lab}>What it says<textarea value={body} rows={10} maxLength={12000} onChange={e => setBody(e.target.value)} style={{ ...field, resize: 'vertical' }} /></label>
    {box(on, setOn, 'Staff can see it')}{box(must, setMust, 'Everyone has to say they have read it')}{moved && box(again, setAgain, 'Ask everyone to read it again (untick only for a small fix, like spelling)')}{moved && <p style={para}>The old words and who read them are kept.</p>}{gap && <p style={{ ...para, color: C.amber }}>There is a gap to fill in, shown in double brackets. Write the real words there.</p>}
    <div style={row}><button type="button" disabled={busy || bad} style={{ ...btn(true), opacity: busy || bad ? 0.55 : 1 }} onClick={() => void save({ action: 'page', id: p?.id ?? null, title, body, must_read: must, on, again })}>Save page</button><button type="button" style={btn()} onClick={close}>Close</button></div>
  </section>
}
function AskFor({ d, busy, act }: { d: Data; busy: boolean; act: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [ids, setIds] = useState<string[]>([]), [type, setType] = useState('rsa'), [name, setName] = useState(''), bad = !ids.length || (type === 'other' && !name.trim())
  return <section style={card}><p style={{ ...para, marginTop: 0 }}>It shows in their app, and is ticked off when they add it. Don’t ask for anything about someone’s health.</p>
    <label style={lab}>What you need<select value={type} onChange={e => setType(e.target.value)} style={field}>{Object.entries(d.types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    {type === 'other' && <label style={lab}>What it is called<input value={name} maxLength={120} onChange={e => setName(e.target.value)} style={field} /></label>}
    <fieldset style={{ border: 'none', padding: 0, margin: '10px 0 0' }}><legend style={{ fontSize: 14, color: C.muted }}>From</legend>{d.people.map(p => <label key={p.id} style={line}><input type="checkbox" checked={ids.includes(p.id)} onChange={e => setIds(x => e.target.checked ? [...x, p.id] : x.filter(y => y !== p.id))} style={tick} />{p.name}</label>)}</fieldset>
    <div style={row}><button type="button" disabled={busy || bad} style={{ ...btn(true), opacity: busy || bad ? 0.55 : 1 }} onClick={() => void act({ action: 'ask', staff_ids: ids, type, name }).then(ok => { if (ok) { setIds([]); setName('') } })}>Ask</button></div>
  </section>
}
