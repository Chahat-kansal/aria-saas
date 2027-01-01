'use client'
/**
 * TEAM-8 — the inbox: everything for this person in one list, each thing once. What has to be read and confirmed comes first, with its button. Then conversations
 * and notices together, newest first. The number at the top is the number on the tab and on Home.
 */
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { InboxItem, InboxMust, InboxView } from '@/lib/staff/inbox'
import { newsOf } from '@/lib/staff/notices'
import { Dot, Kudos, Mood, NewChat, NewGroup, NewPoll, Poll, Thread, type Act } from './Chat'
import { saysNew } from './new-count'
import { NoticeSettings } from './Notices'
import { Btn, Card, Empty, Failed, fs, Note, Own, PageTop, Row, Rows, send, Sheet, Skeleton, T, Title, useLoad } from './ui'
import { useWords } from './words'

const URL_ = '/api/staff/portal/inbox', CHAT = '/api/staff/portal/chat', NOTICES = '/api/staff/portal/notices', FIRST = 15

export function Inbox() {
  const { w, known, at } = useWords(), router = useRouter()
  const { state, data: d, stale, reload, set } = useLoad<InboxView>(URL_)
  const [open, setOpen] = useState<{ key: string; name: string } | null>(null), [sheet, setSheet] = useState<'new' | 'group' | 'poll' | 'kudos' | null>(null), [read, setRead] = useState<Extract<InboxItem, { what: 'notice' }> | null>(null), [all, setAll] = useState(false), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [about, setAbout] = useState('')
  useEffect(() => { if (d) saysNew(d.new) }, [d])
  useEffect(() => { if (open) return; const t = setInterval(() => { if (document.visibilityState === 'visible') void reload() }, 20_000); return () => clearInterval(t) }, [reload, open])
  // TEAM-5 — "Ask someone about it" on a shift: pick who, and the message is started for them. Nothing is sent until they press Send.
  useEffect(() => { const a = new URLSearchParams(window.location.search).get('about'); if (a) { setAbout(`About ${a.slice(0, 120)}: `); setSheet('new') } }, [])
  // The phone's own Back button leaves the conversation, not the inbox.
  const go = (key: string, name: string) => { setSheet(null); setErr(''); setOpen({ key, name }); window.history.pushState({ thread: key }, '') }
  useEffect(() => { const back = () => { setAbout(''); setOpen(null); void reload() }; window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back) }, [reload])
  const act: Act = useCallback(async body => { setErr(''); setSaid(''); const r = await send(CHAT, 'POST', body); if (!r.ok) setErr(r.error); return r }, []), shut = useCallback(() => { setSheet(null); setErr('') }, [])

  if (open && d) return <Thread key={open.key} start={about} url={CHAT} join="?" thread={open} owner={false} lang={d.language} onLang={l => set({ ...d, language: l })} onBack={() => window.history.back()} />
  if (state === 'denied') return <Card style={{ marginTop: 40 }}><p style={{ margin: 0, fontSize: fs(16), lineHeight: 1.5 }}>{w('Your login isn’t on a team yet. Ask your manager for an invite.')}</p></Card>
  if (!d) return <div><PageTop title={w('Inbox')} />{state === 'failed' ? <Failed what={w('Your messages')} onTry={() => void reload()} /> : <Skeleton blocks={[48, 72, 72, 72]} />}</div>

  const lower = (i: InboxItem): InboxView => { const left = d.items.map(x => (x.id === i.id ? { ...x, new: 0 } : x)); return { ...d, items: left, new: left.reduce((n, x) => n + x.new, 0) + d.must.length } }
  const press = (i: Extract<InboxItem, { what: 'notice' }>) => {
    if (i.new && i.mark) { set(lower(i)); void send(NOTICES, 'PATCH', { ids: [i.mark] }) }
    if (i.url) router.push(i.url); else setRead(i)
  }
  const confirm = async (m: InboxMust) => {
    setBusy(m.id)
    const r = m.page ? await send('/api/staff/portal/handbook', 'POST', { id: m.id, ...m.page }) : await act({ do: 'confirm', id: m.id })
    setBusy(''); if (r.ok) await reload(); else setErr(r.error)
  }
  const readAll = async () => { setBusy('all'); setErr(''); const r = await send(NOTICES, 'PATCH', { all: true }); setBusy(''); if (r.ok) await reload(); else setErr(r.error) }
  const list = all ? d.items : d.items.slice(0, FIRST), notices = d.items.some(i => i.what === 'notice' && i.new > 0)
  const count = (n: number) => n > 0 && <span aria-label={w('{n} new', { n })} style={{ minWidth: 26, height: 26, boxSizing: 'border-box', borderRadius: 13, padding: '0 7px', background: T.deep, color: '#fff', fontSize: fs(14), fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>
  const when = (iso: string | null) => iso && <span style={{ display: 'block', fontSize: fs(14), color: T.muted }}>{at(iso)}</span>
  return (
    <div>
      <PageTop title={w('Inbox')} sub={<span data-testid="unread-count" data-count={d.new}>{d.new ? w('{n} new', { n: d.new }) : w('Nothing new')}</span>} right={notices ? <Btn kind="plain" style={{ minHeight: 44 }} busy={busy === 'all'} onClick={() => void readAll()}>{w('Mark notices read')}</Btn> : undefined} />
      {stale && <div style={{ marginBottom: 12 }}><Note tone="warn">{w('This could not be refreshed, so it may be out of date.')}</Note></div>}
      {said && <div style={{ marginBottom: 12 }}><Note tone="good">{said}</Note></div>}{err && !sheet && <div style={{ marginBottom: 12 }}><Note>{err}</Note></div>}

      {d.must.map(m => <Must key={m.id} m={m} busy={busy === m.id} onDone={() => void confirm(m)} />)}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '0 0 14px' }}>
        <Btn style={{ minHeight: 44 }} onClick={() => setSheet('new')}>{w('New chat')}</Btn>
        <Btn kind="plain" style={{ minHeight: 44 }} onClick={() => setSheet('poll')}>{w('Poll')}</Btn>
        <Btn kind="plain" style={{ minHeight: 44 }} onClick={() => setSheet('kudos')}>{w('Say thanks')}</Btn>
        <Btn kind="plain" style={{ minHeight: 44 }} onClick={() => router.push('/staff/portal/posts')}>{w('Draft a post')}</Btn>
      </div>
      <Rows label={w('Messages and notices')}>
        {list.map(i => {
          if (i.what === 'thread') { const t = i.thread, team = t.key === 'team', name = team ? w('Everyone') : <Own>{t.name}</Own>; return <Row key={i.id} data-testid="inbox-item" data-kind="chat" data-id={i.id} onClick={() => go(t.key, t.name)} strong={i.new > 0} mark={<Dot name={team ? '★' : t.name} color={team ? T.deep : d.people.find(p => 'dm:' + p.id === t.key)?.color ?? T.muted} />} title={name} sub={<>{t.last ? <>{t.last_from === 'You' ? w('You') : <Own>{t.last_from}</Own>}: <Own>{t.last}</Own></> : w('Nothing said yet')}{when(i.at)}</>} right={count(i.new)} /> }
          return <Row key={i.id} data-testid="inbox-item" data-kind="notice" data-id={i.id} onClick={() => press(i)} strong={i.new > 0} mark={<span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 10, flexShrink: 0, background: i.urgent ? T.redTint : T.up, color: i.urgent ? T.red : T.deep, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9ZM10 19.500a2.200 2.200 0 0 0 4 0" /></svg></span>}
            title={<>{i.urgent && <span style={{ color: T.red }}>{w('Urgent')}: </span>}{i.kind === 'news' ? <Own>{i.title}</Own> : known(i.title)}</>} sub={<span data-testid="notice" data-kind={newsOf(i.kind, i.body)} style={{ display: 'block' }}><span style={i.url ? undefined : { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{i.kind === 'news' ? <Own>{i.body}</Own> : known(i.body)}</span>{when(i.at)}</span>} right={count(i.new)} />
        })}
      </Rows>
      {d.items.length > FIRST && !all && <Btn kind="plain" style={{ width: '100%', marginTop: 10 }} onClick={() => setAll(true)}>{w('Show {n} older', { n: d.items.length - FIRST })}</Btn>}
      {d.items.length === 1 && d.items[0].what === 'thread' && !d.items[0].thread.last && <div style={{ marginTop: 12 }}><Empty title={w('No messages yet')}>{w('Your roster, answers to your requests and messages from work show here.')}</Empty></div>}

      {d.polls.length > 0 && <><Title>{w('Polls')}</Title>{d.polls.map(p => <Poll key={p.id} p={p} act={act} onDone={reload} />)}</>}
      {d.mood.ask && <Mood act={act} onDone={() => { setSaid(w('Thanks. No name is kept with your answer.')); void reload() }} />}
      {d.mood.weeks.length > 0 && <Weeks weeks={d.mood.weeks} />}
      <NoticeSettings />

      {read && <Sheet title={read.kind === 'news' ? read.title : known(read.title)} onClose={() => setRead(null)}><p style={{ margin: 0, fontSize: fs(16), lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{read.kind === 'news' ? <Own>{read.body}</Own> : known(read.body)}</p><p style={{ margin: '10px 0 0', fontSize: fs(14), color: T.muted }}>{at(read.at)}</p></Sheet>}
      {sheet === 'new' && <NewChat people={d.people} onClose={shut} onPick={go} onGroup={() => setSheet('group')} />}
      {sheet === 'group' && <NewGroup people={d.people} err={err} onClose={shut} act={act} onMade={(id, name) => go('group:' + id, name)} />}
      {sheet === 'poll' && <NewPoll owner={false} err={err} onClose={shut} act={act} onDone={() => { shut(); setSaid(w('Poll started. Everyone can vote here.')); void reload() }} />}
      {sheet === 'kudos' && <Kudos people={d.people} err={err} onClose={shut} act={act} onDone={only => { shut(); setSaid(only ? w('Thanks sent.') : w('Thanks posted to everyone.')); void reload() }} />}
    </div>
  )
}
function Weeks({ weeks }: { weeks: InboxView['mood']['weeks'] }) {
  const { w, day } = useWords()
  return <><Title>{w('How the team’s weeks were')}</Title><Card>{weeks.map(x => <p key={x.week_start} style={{ margin: '4px 0', fontSize: fs(15) }}>{w('Week of {day}', { day: day(x.week_start) })}: <b>{w('{n} out of 4', { n: x.avg_score.toFixed(1) })}</b><span style={{ color: T.muted }}>, {w('{n} answers', { n: x.responses })}</span></p>)}<p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>{w('Shown after the week ends, and only when four or more people answered. No names are kept.')}</p></Card></>
}
/** Something to read. It counts as read when they say so, never because the page was opened. A long one is opened first: nobody can agree to words they have not been shown. */
const LONG = 600
function Must({ m, busy, onDone }: { m: InboxMust; busy: boolean; onDone: () => void }) {
  const { w, at } = useWords(), [open, setOpen] = useState(m.body.length <= LONG)
  return (
    <Card accent={T.red} style={{ marginBottom: 12 }}><div data-testid="inbox-item" data-kind="must_read" data-id={m.id}>
      <p style={{ margin: 0, fontSize: fs(14.5), fontWeight: 700, color: T.red }}>{w('Please read and confirm')}</p>
      {m.title && <p style={{ margin: '4px 0 0', fontSize: fs(17), fontWeight: 700 }}><Own>{m.title}</Own></p>}
      <p style={{ margin: '4px 0 0', fontSize: fs(16), lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><Own>{open ? m.body : m.body.slice(0, 200).trimEnd() + '…'}</Own></p>
      <p style={{ margin: '6px 0 0', fontSize: fs(14), color: T.muted }}>{m.from ? <Own>{m.from}</Own> : w('Handbook')}, {at(m.at)}</p>
      {open ? <Btn data-testid="must-read-done" data-id={m.id} style={{ width: '100%', marginTop: 12 }} busy={busy} onClick={onDone}>{w('I have read this')}</Btn> : <Btn kind="soft" style={{ width: '100%', marginTop: 12 }} onClick={() => setOpen(true)}>{w('Read all of it')}</Btn>}
    </div></Card>
  )
}
