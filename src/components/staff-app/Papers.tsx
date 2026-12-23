'use client'
/** TEAM-2 — the staff side of policies and first days: the home card, one policy to read, and what they have signed. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { MyPapers } from '@/lib/staff/team-papers-store'
import type { PolicyView, WelcomeView } from '@/lib/staff/team-papers'
import { Btn, Card, dayOf, Note, send, T, Title } from './ui'

export const PAPERS = '/api/staff/portal/papers'
const p = { margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 } as const
const button = { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 12, borderRadius: 13, border: '1px solid #cfd9d3', color: T.ink, fontSize: 15, fontWeight: 600, textDecoration: 'none' } as const
export function useMyPapers() {
  const [d, setD] = useState<MyPapers | null>(null), [failed, setFailed] = useState(false)
  const load = useCallback(async () => { try { const r = await fetch(PAPERS); if (!r.ok) throw new Error(); setD(await r.json() as MyPapers); setFailed(false) } catch { setFailed(true) } }, [])
  useEffect(() => { void load() }, [load])
  return { d, failed, load }
}

export function Welcome({ w, onDone }: { w: WelcomeView; onDone: () => Promise<void> | void }) {
  const [ticks, setTicks] = useState<Record<string, boolean>>({}), [err, setErr] = useState('')
  const tick = async (id: string, done: boolean) => { setTicks(t => ({ ...t, [id]: done })); setErr(''); const r = await send(PAPERS, 'POST', { action: 'tick', id, done }); if (r.ok) await onDone(); else { setTicks(t => ({ ...t, [id]: !done })); setErr(r.error) } }
  return (
    <Card accent={T.sage} style={{ marginTop: 14 }}>
      <b style={{ fontSize: 17, color: T.ink }}>Welcome to the team</b>
      {w.words && <p style={{ ...p, marginTop: 6, whiteSpace: 'pre-wrap' }}>{w.words}</p>}
      {w.buddy && <p style={{ ...p, marginTop: 6 }}><b>{w.buddy}</b> is looking after you. Ask them anything.</p>}
      {w.video && <a href={w.video} target="_blank" rel="noreferrer noopener" style={button}>Watch the welcome video</a>}
      {w.tasks.length > 0 && <div style={{ marginTop: 10 }}><div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Your first days</div>{w.tasks.map(t => { const on = ticks[t.id] ?? t.done; return <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 46, fontSize: 15, color: on ? T.muted : T.ink, textDecoration: on ? 'line-through' : 'none' }}><input type="checkbox" checked={on} onChange={e => void tick(t.id, e.target.checked)} style={{ width: 22, height: 22, accentColor: T.deep, flexShrink: 0 }} />{t.title}</label> })}</div>}
      {err && <Note>{err}</Note>}
    </Card>
  )
}

/** On the home page: only what still needs this person. Nothing at all when there is nothing. */
export function FirstDays() {
  const { d, load } = useMyPapers()
  if (!d) return null
  const unread = d.policies.filter(x => !x.read_at)
  return (
    <>
      {d.welcome && <Welcome w={d.welcome} onDone={load} />}
      {d.buddy_for.length > 0 && <Card style={{ marginTop: 14 }}><p style={p}>You are the buddy for <b>{d.buddy_for.join(' and ')}</b>. Show them around and check in on their first shifts.</p></Card>}
      {d.paperwork && <Card accent="#d79a3f" style={{ marginTop: 14 }}><p style={p}><b>Finish your paperwork.</b>{d.paperwork.left.length > 0 && <> Still to do: {d.paperwork.left.join(', ').toLowerCase()}.</>}</p><a href={d.paperwork.link} style={button}>Finish it</a></Card>}
      {unread.length > 0 && <Card accent="#d79a3f" style={{ marginTop: 14 }}><p style={p}><b>{unread.length === 1 ? 'One policy to read' : `${unread.length} policies to read`}</b>: {unread.map(x => x.title).join(', ')}.</p><Link href="/staff/portal/papers" style={button}>Read {unread.length === 1 ? 'it' : 'them'}</Link></Card>}
    </>
  )
}

export function PolicyCard({ x, onDone }: { x: PolicyView; onDone: () => Promise<void> | void }) {
  const [open, setOpen] = useState(!x.read_at), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const read = async () => { setBusy(true); setErr(''); const r = await send(PAPERS, 'POST', { action: 'read', id: x.id, hash: x.hash }); setBusy(false); if (r.ok) setOpen(false); else setErr(r.error); await onDone() }
  return (
    <Card style={{ marginBottom: 12 }} accent={x.read_at ? undefined : '#d79a3f'}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} style={{ display: 'flex', width: '100%', minHeight: 48, justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 0, background: 'none', border: 'none', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' }}>
        <span><b style={{ display: 'block', fontSize: 16, color: T.ink }}>{x.title}</b><span style={{ fontSize: 14, color: x.read_at ? T.muted : T.amber }}>{x.read_at ? `You read this on ${dayOf(x.read_at)}` : x.changed ? 'Changed since you read it' : 'Not read yet'}</span></span><span aria-hidden="true" style={{ color: T.muted, fontSize: 20 }}>{open ? '−' : '+'}</span>
      </button>
      {open && <><div style={{ ...p, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', paddingTop: 10 }}>{x.body}</div>
        {!x.read_at && <><Btn style={{ width: '100%', marginTop: 14 }} busy={busy} onClick={() => void read()}>I have read this</Btn><p style={{ fontSize: 14, color: T.muted, lineHeight: 1.45, margin: '8px 0 0' }}>This tells your manager you have read it. It is not a signature. Ask them about anything you are not sure of.</p></>}</>}
      {err && <Note>{err}</Note>}
    </Card>
  )
}
export function Signed({ list }: { list: MyPapers['signed'] }) {
  return <><Title>What you have signed</Title><Card style={{ padding: list.length ? '2px 16px' : 16 }}>{list.length ? list.map((s, i) => <a key={s.doc} href={`${PAPERS}/signed?pack=${s.pack}&doc=${s.doc}`} target="_blank" rel="noreferrer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 60, textDecoration: 'none', borderTop: i ? '1px solid ' + T.line : 'none' }}><span><b style={{ display: 'block', fontSize: 15.5, color: T.ink }}>{s.name}</b><span style={{ fontSize: 14, color: T.muted }}>Signed {dayOf(s.at)}</span></span><span style={{ fontSize: 14, fontWeight: 600, color: T.deep }}>Open</span></a>) : <p style={{ ...p, color: T.muted }}>Nothing signed in Aria yet.</p>}</Card></>
}
