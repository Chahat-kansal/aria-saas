'use client'
/** TEAM-2 — the home card for someone's first days and anything left to do, and what they have signed. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { MyPapers } from '@/lib/staff/team-papers-store'
import type { WelcomeView } from '@/lib/staff/team-papers'
import { around, HERE } from './around'
import { Card, dayOf, Failed, fs, Note, Own, send, T, Title } from './ui'
import { useWords } from './words'

export const PAPERS = '/api/staff/portal/papers'
const p = { margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.5 } as const
const button = { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 12, padding: '0 16px', borderRadius: 10, border: '1px solid ' + T.rim, color: T.ink, fontSize: fs(15), fontWeight: 600, textDecoration: 'none' } as const
export function useMyPapers() {
  const [d, setD] = useState<MyPapers | null>(null), [failed, setFailed] = useState(false)
  const load = useCallback(async () => { try { const r = await fetch(PAPERS); if (!r.ok) throw new Error(); setD(await r.json() as MyPapers); setFailed(false) } catch { setFailed(true) } }, [])
  useEffect(() => { void load() }, [load])
  return { d, failed, load }
}

export function Welcome({ w: v, onDone }: { w: WelcomeView; onDone: () => Promise<void> | void }) {
  const { w } = useWords(), [ticks, setTicks] = useState<Record<string, boolean>>({}), [err, setErr] = useState('')
  const tick = async (id: string, done: boolean) => { setTicks(t => ({ ...t, [id]: done })); setErr(''); const r = await send(PAPERS, 'POST', { action: 'tick', id, done }); if (r.ok) await onDone(); else { setTicks(t => ({ ...t, [id]: !done })); setErr(r.error) } }
  return (
    <Card accent={T.sage} style={{ marginTop: 14 }}>
      <b style={{ fontSize: fs(17), color: T.ink }}>{w('Welcome to the team')}</b>
      {v.words && <p style={{ ...p, marginTop: 6, whiteSpace: 'pre-wrap' }}><Own>{v.words}</Own></p>}
      {v.buddy && <p style={{ ...p, marginTop: 6 }}>{around(w('{name} is looking after you. Ask them anything.', { name: HERE }), <b>{v.buddy}</b>)}</p>}
      {v.video && <a href={v.video} target="_blank" rel="noreferrer noopener" style={button}>{w('Watch the welcome video')}</a>}
      {v.tasks.length > 0 && <div style={{ marginTop: 10 }}><div style={{ fontSize: fs(14), fontWeight: 600, color: T.ink }}>{w('Your first days')}</div>{v.tasks.map(t => { const on = ticks[t.id] ?? t.done; return <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 46, fontSize: fs(15), color: on ? T.muted : T.ink, textDecoration: on ? 'line-through' : 'none' }}><input type="checkbox" checked={on} onChange={e => void tick(t.id, e.target.checked)} style={{ width: 22, height: 22, accentColor: T.deep, flexShrink: 0 }} /><Own>{t.title}</Own></label> })}</div>}
      {err && <Note>{err}</Note>}
    </Card>
  )
}

/** On the home page: only what still needs this person. Nothing at all when there is nothing. */
export function FirstDays() {
  const { d, failed, load } = useMyPapers(), { w } = useWords()
  // A read that failed is said: "nothing to do" would be a guess, and paperwork with a date on it would be missed.
  if (!d) return failed ? <div style={{ marginTop: 14 }}><Failed what={w('Your papers')} onTry={() => void load()} /></div> : null
  const unread = d.to_read
  return (
    <>
      {d.welcome && <Welcome w={d.welcome} onDone={load} />}
      {d.buddy_for.length > 0 && <Card style={{ marginTop: 14 }}><p style={p}>{around(w('You are the buddy for {name}. Show them around and check in on their first shifts.', { name: HERE }), <b>{d.buddy_for.join(', ')}</b>)}</p></Card>}
      {d.paperwork && <Card accent={T.amber} style={{ marginTop: 14 }}><p style={p}><b>{w('Finish your paperwork.')}</b>{d.paperwork.left.length > 0 && <> {w('{n} still to do', { n: d.paperwork.left.length })}: <Own>{d.paperwork.left.join(', ').toLowerCase()}</Own>.</>}</p><a href={d.paperwork.link} style={button}>{w('Finish it')}</a></Card>}
      {unread.length > 0 && <Card accent={T.amber} style={{ marginTop: 14 }}><p style={p}><b>{unread.length === 1 ? w('One handbook page to read') : w('{n} handbook pages to read', { n: unread.length })}</b>: <Own>{unread.join(', ')}</Own>.</p><Link href="/staff/portal/handbook" style={button}>{w('Read now')}</Link></Card>}
    </>
  )
}

export function Signed({ list }: { list: MyPapers['signed'] }) {
  return <><Title>What you have signed</Title><Card style={{ padding: list.length ? '2px 16px' : 16 }}>{list.length ? list.map((s, i) => <a key={s.doc} href={`${PAPERS}/signed?pack=${s.pack}&doc=${s.doc}`} target="_blank" rel="noreferrer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 60, textDecoration: 'none', borderTop: i ? '1px solid ' + T.line : 'none' }}><span><b style={{ display: 'block', fontSize: fs(15.5), color: T.ink }}>{s.name}</b><span style={{ fontSize: fs(14), color: T.muted }}>Signed {dayOf(s.at)}</span></span><span style={{ fontSize: fs(14), fontWeight: 600, color: T.deep }}>Open</span></a>) : <p style={{ ...p, color: T.muted }}>Nothing signed in Aria yet.</p>}</Card></>
}
