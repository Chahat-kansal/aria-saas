'use client'
/**
 * TEAM-2 — the team chat: everyone, groups and one-to-one. The same screen for staff and (owner) the owner.
 * Translate is a tap on one message: nothing is translated, and no model is called, until somebody taps it. The original always stays.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { CatchInput } from '@/components/catch'
import { CHAT_LANGUAGES } from '@/lib/staff/chat-languages'
import type { ChatHome, ChatMessage, PollView, ThreadRow } from '@/lib/staff/chat'
import { newId } from '@/lib/staff/offline-clock'
import { smallPhoto } from './small-jpeg'
import { Btn, Card, FIELD, Group, Label, Note, PageTop, send, Sheet, T, Title } from './ui'

const link: React.CSSProperties = { minHeight: 44, padding: '0 8px', background: 'none', border: 'none', color: T.deep, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
const when = (iso: string) => { const d = new Date(iso), t = d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}, ${t}` }
const Dot = ({ name, color, size = 40 }: { name: string; color: string; size?: number }) => <span aria-hidden="true" style={{ width: size, height: size, borderRadius: size / 2, background: color, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.4, fontWeight: 700, flexShrink: 0 }}>{name.slice(0, 1)}</span>
const pill = (on: boolean): React.CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 12, fontSize: 15, fontFamily: 'inherit', cursor: 'pointer', background: on ? T.deep : '#fff', color: on ? '#fff' : T.ink, border: '1px solid ' + (on ? T.deep : '#cfd9d3') })
const MOODS = [[4, '😀', 'Great'], [3, '🙂', 'Good'], [2, '😕', 'Not great'], [1, '😞', 'Rough']] as const

export function Chat({ owner = false }: { owner?: boolean }) {
  const url = '/api/staff/portal/chat' + (owner ? '?as=owner' : ''), join = owner ? '&' : '?'
  const [d, setD] = useState<ChatHome | null>(null), [state, setState] = useState<'loading' | 'ok' | 'denied' | 'failed'>('loading'), [open, setOpen] = useState<{ key: string; name: string } | null>(null), [sheet, setSheet] = useState<'new' | 'group' | 'poll' | 'kudos' | 'must' | null>(null), [err, setErr] = useState(''), [said, setSaid] = useState('')
  const load = useCallback(async () => {
    try { const r = await fetch(url); if ([401, 403, 400].includes(r.status)) { setState('denied'); return } if (!r.ok) throw new Error(); setD(await r.json() as ChatHome); setState('ok') } catch { setState(s => (s === 'ok' ? s : 'failed')) }
  }, [url])
  useEffect(() => { if (open) return; void load(); const t = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 20_000); return () => clearInterval(t) }, [load, open])
  // TEAM-5 — "Ask someone about it" on a shift: pick who, and the message is started for them. Nothing is sent until they press Send.
  const [about, setAbout] = useState('')
  useEffect(() => { const a = owner ? null : new URLSearchParams(window.location.search).get('about'); if (a) { setAbout(`About ${a.slice(0, 120)}: `); setSheet('new') } }, [owner])
  const act = useCallback(async (body: Record<string, unknown>) => { setErr(''); setSaid(''); const r = await send(url, 'POST', body); if (!r.ok) setErr(r.error); return r }, [url])
  const shut = useCallback(() => { setSheet(null); setErr('') }, [])

  if (state === 'denied') return <Card style={{ marginTop: 40 }}><p style={{ margin: 0, fontSize: 16, color: T.ink, lineHeight: 1.5 }}>{owner ? 'This page is for the owner. Sign in with the owner’s login.' : 'Your login isn’t on a team yet. Ask your manager for an invite.'}</p></Card>
  if (!d) return state === 'failed' ? <Card style={{ marginTop: 40 }}><Note>The chat could not be loaded. Check your signal.</Note><Btn style={{ width: '100%', marginTop: 12 }} onClick={() => void load()}>Try again</Btn></Card> : <div aria-busy="true" aria-label="Loading" className="animate-pulse">{[60, 78, 78, 78].map((h, i) => <div key={i} style={{ height: h, borderRadius: 18, background: 'rgba(45,82,64,.08)', marginBottom: 12 }} />)}</div>
  if (open) return <Thread key={open.key} start={about} url={url} join={join} thread={open} owner={owner} lang={d.language} onLang={l => setD({ ...d, language: l })} onBack={() => { setAbout(''); setOpen(null) }} />

  const row = (t: ThreadRow, i: number) => (
    <button type="button" key={t.key} onClick={() => setOpen({ key: t.key, name: t.name })} style={{ display: 'flex', width: '100%', gap: 12, alignItems: 'center', minHeight: 68, padding: '10px 16px', background: 'none', border: 'none', borderTop: i ? '1px solid ' + T.line : 'none', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' }}>
      <Dot name={t.key === 'team' ? '★' : t.name} color={t.key === 'team' ? T.deep : d.people.find(p => 'dm:' + p.id === t.key)?.color ?? '#5d6e66'} />
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 16, fontWeight: 600, color: T.ink }}>{t.name}</span><span style={{ display: 'block', fontSize: 14, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.last ? `${t.last_from}: ${t.last}` : 'Nothing said yet'}</span>{t.must > 0 && <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, color: T.red }}>{t.must} to read and confirm</span>}</span>
      {t.unread > 0 && <span aria-label={`${t.unread} new`} style={{ minWidth: 26, height: 26, borderRadius: 13, padding: '0 7px', background: T.deep, color: '#fff', fontSize: 13.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{t.unread}</span>}
    </button>
  )
  return (
    <div>
      <PageTop title="Team chat" sub="Everyone, groups and one-to-one. Tap Translate on any message to read it in your language." />
      {owner && <a href="/dashboard/staff" style={{ ...link, display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginTop: -10 }}>‹ Staff page</a>}
      {said && <Note tone="good">{said}</Note>}{err && !sheet && <Note>{err}</Note>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '10px 0 14px' }}>
        <Btn style={{ minHeight: 44 }} onClick={() => setSheet('new')}>New chat</Btn>
        {owner && <Btn kind="soft" style={{ minHeight: 44 }} onClick={() => setSheet('must')}>Must-read</Btn>}
        <Btn kind="plain" style={{ minHeight: 44 }} onClick={() => setSheet('poll')}>Poll</Btn>
        <Btn kind="plain" style={{ minHeight: 44 }} onClick={() => setSheet('kudos')}>Say thanks</Btn>
      </div>
      <Card style={{ padding: 0 }}>{d.threads.map(row)}</Card>

      {d.polls.length > 0 && <><Title>Polls</Title>{d.polls.map(p => <Poll key={p.id} p={p} act={act} onDone={load} />)}</>}
      {d.mood.ask && <Mood act={act} onDone={() => { setSaid('Thanks. No name is kept with your answer.'); void load() }} />}
      {d.mood.weeks.length > 0 ? <><Title>How the team’s weeks were</Title><Card>{d.mood.weeks.map(w => <p key={w.week_start} style={{ margin: '4px 0', fontSize: 15, color: T.ink }}>Week of {when(w.week_start + 'T12:00:00').split(',')[0]}: <b>{w.avg_score.toFixed(1)} out of 4</b><span style={{ color: T.muted }}>, {w.responses} answers</span></p>)}<p style={{ margin: '8px 0 0', fontSize: 13.5, color: T.muted, lineHeight: 1.45 }}>Shown after the week ends, and only when four or more people answered. No names are kept.</p></Card></>
        : owner && <p style={{ margin: '18px 4px 0', fontSize: 14, color: T.muted, lineHeight: 1.5 }}>Staff are asked once a week how it was, with no names. You see it after the week ends, once four or more people have answered.</p>}

      {sheet === 'new' && <Sheet title="New chat" onClose={shut}>{d.people.map(p => <button type="button" key={p.id} onClick={() => { shut(); setOpen({ key: 'dm:' + p.id, name: p.name }) }} style={{ display: 'flex', width: '100%', gap: 12, alignItems: 'center', minHeight: 56, background: 'none', border: 'none', borderTop: '1px solid ' + T.line, fontFamily: 'inherit', fontSize: 16, color: T.ink, textAlign: 'left', cursor: 'pointer' }}><Dot name={p.name} color={p.color} size={36} />{p.name}</button>)}{!d.people.length && <p style={{ fontSize: 15, color: T.muted }}>Nobody else is on the team yet.</p>}<Btn kind="soft" style={{ width: '100%', marginTop: 14 }} onClick={() => setSheet('group')}>Make a group</Btn></Sheet>}
      {sheet === 'group' && <NewGroup people={d.people} err={err} onClose={shut} act={act} onMade={(id, name) => { shut(); setOpen({ key: 'group:' + id, name }) }} />}
      {sheet === 'poll' && <NewPoll owner={d.owner} err={err} onClose={shut} act={act} onDone={() => { shut(); setSaid('Poll started. Everyone can vote here.'); void load() }} />}
      {sheet === 'kudos' && <Kudos people={d.people} err={err} onClose={shut} act={act} onDone={() => { shut(); setSaid('Thanks posted to everyone.'); void load() }} />}
      {sheet === 'must' && <Must err={err} onClose={shut} act={act} onDone={() => { shut(); setSaid('Posted. Open Everyone to see who has confirmed.'); void load() }} />}
    </div>
  )
}
type Act = (body: Record<string, unknown>) => Promise<{ ok: boolean; error: string; data: Record<string, unknown> }>

function Thread({ start = '', url, join, thread, owner, lang, onLang, onBack }: { start?: string; url: string; join: string; thread: { key: string; name: string }; owner: boolean; lang: string | null; onLang: (l: string) => void; onBack: () => void }) {
  const [list, setList] = useState<ChatMessage[] | null>(null), [more, setMore] = useState(false), [members, setMembers] = useState<string[]>([]), [text, setText] = useState(start), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [tr, setTr] = useState<Record<string, { text: string; label: string }>>({}), [pick, setPick] = useState<string | null>(null), [menu, setMenu] = useState<string | null>(null)
  const foot = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null), pending = useRef<{ text: string; id: string } | null>(null), count = useRef(0)
  const get = useCallback(async (before?: string) => {
    try {
      const r = await fetch(`${url}${join}thread=${encodeURIComponent(thread.key)}${before ? '&before=' + encodeURIComponent(before) : ''}`), j = await r.json() as { messages: ChatMessage[]; more: boolean; members: string[]; error?: string }
      if (!r.ok) { setErr(j.error ?? 'The chat could not be loaded.'); return }
      setErr('')
      // Older pages already on screen stay; the newest page replaces what it overlaps.
      setList(was => (before ? [...j.messages, ...(was ?? [])] : [...(was ?? []).filter(m => j.messages.length > 0 && m.at < j.messages[0].at), ...j.messages]))
      if (before || !count.current) setMore(j.more)
      setMembers(j.members)
    } catch { setErr('No connection. Showing what loaded last.') }
  }, [url, join, thread.key])
  useEffect(() => { void get(); const t = setInterval(() => { if (document.visibilityState === 'visible') void get() }, 8_000); return () => clearInterval(t) }, [get])
  const last = list?.at(-1)?.id
  useEffect(() => { count.current = list?.length ?? 0; if (last) foot.current?.scrollIntoView({ block: 'end' }) // only when something new arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last])
  const act = async (key: string, body: Record<string, unknown>) => { setBusy(key); setErr(''); const r = await send(url, 'POST', body); setBusy(''); if (!r.ok) setErr(r.error); return r }
  const say = async () => {
    // The same words tried again after a failure go under the same id, so they cannot appear twice.
    if (pending.current?.text !== text) pending.current = { text, id: newId() }
    const r = await act('say', { do: 'say', thread: thread.key, text, id: pending.current.id })
    if (r.ok) { setText(''); pending.current = null; await get() }
  }
  const photo = async (f: File | undefined) => {
    if (!f) return
    setBusy('photo'); setErr('')
    const small = await smallPhoto(f)
    if (!small) { setBusy(''); setErr('That photo could not be opened. Try another one.'); return }
    const form = new FormData(); form.append('thread', thread.key); form.append('file', small, 'photo.jpg'); if (owner) form.append('as', 'owner')
    const r = await send('/api/staff/portal/chat/photo', 'POST', form); setBusy('')
    if (r.ok) await get(); else setErr(r.error)
  }
  const translate = async (id: string, to: string | null) => {
    if (!to) { setPick(id); return }
    setPick(null)
    const r = await act('t' + id, { do: 'translate', id, lang: to })
    if (r.ok) setTr(x => ({ ...x, [id]: { text: String(r.data.translation), label: String(r.data.language) } }))
  }
  const choose = async (to: string) => { const id = pick; onLang(to); void send(url, 'POST', { do: 'language', lang: to }); if (id && id !== 'set') await translate(id, to); else setPick(null) }
  return (
    <div>
      <header style={{ position: 'sticky', top: 0, zIndex: 5, background: T.bg, display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0 8px', borderBottom: '1px solid ' + T.line }}>
        <button type="button" onClick={onBack} aria-label="Back to chats" style={{ ...link, fontSize: 24, width: 44 }}>‹</button>
        <h1 style={{ flex: 1, minWidth: 0, fontFamily: T.display, fontSize: 24, fontWeight: 600, color: T.ink, margin: 0 }}>{thread.name}{members.length > 0 && <span style={{ display: 'block', fontFamily: 'inherit', fontSize: 14, color: T.muted }}>{members.join(', ')}</span>}</h1>
        <button type="button" onClick={() => setPick('set')} style={link}>{CHAT_LANGUAGES.find(l => l.code === lang)?.label ?? 'Language'}</button>
      </header>
      {more && list && <Btn kind="plain" style={{ width: '100%', margin: '10px 0' }} onClick={() => void get(list[0].at)}>Earlier messages</Btn>}
      {!list && !err && <p style={{ color: T.muted, fontSize: 15 }}>Loading…</p>}
      {list?.length === 0 && <p style={{ color: T.muted, fontSize: 15, textAlign: 'center', margin: '30px 0' }}>Nothing here yet. Say hello.{thread.key.startsWith('dm:') && <><br />Only the two of you see this in the app.</>}</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 0' }}>
        {list?.map(m => (
          <article key={m.id} style={{ alignSelf: m.kind === 'must' || m.kind === 'result' ? 'stretch' : m.mine ? 'flex-end' : 'flex-start', maxWidth: m.kind === 'must' || m.kind === 'result' ? '100%' : '86%', minWidth: 0 }}>
            <div style={{ background: m.removed ? 'transparent' : m.kind === 'must' ? T.redTint : m.kind === 'kudos' || m.kind === 'result' ? T.amberTint : m.mine ? '#dcebe1' : '#fff', border: '1px solid ' + (m.kind === 'must' && !m.removed ? '#e7b9b8' : T.line), borderRadius: 16, padding: '9px 13px' }}>
              {!m.mine && <div style={{ fontSize: 13.5, fontWeight: 700, color: T.deep }}>{m.from_name}{m.kind === 'handover' ? ', handover' : ''}</div>}
              {m.kind === 'must' && !m.removed && <div style={{ fontSize: 14, fontWeight: 700, color: T.red }}>Must read{m.title ? ': ' + m.title : ''}</div>}
              {m.kind === 'text' && m.title && <div style={{ fontSize: 15.5, fontWeight: 700, color: T.ink }}>{m.title}</div>}
              {/* eslint-disable-next-line @next/next/no-img-element -- a private one-off link, not a site image */}
              {m.photo && <a href={m.photo} target="_blank" rel="noreferrer"><img src={m.photo} alt={m.body} style={{ display: 'block', width: '100%', maxHeight: 300, objectFit: 'cover', borderRadius: 11, margin: '4px 0' }} /></a>}
              <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, color: m.removed ? T.muted : T.ink, fontStyle: m.removed ? 'italic' : 'normal', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.removed ? 'Message removed' : m.body}</p>
              {tr[m.id] && <p dir="auto" style={{ margin: '7px 0 0', paddingTop: 7, borderTop: '1px solid rgba(45,82,64,.18)', fontSize: 16, lineHeight: 1.45, color: T.ink, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><span style={{ display: 'block', fontSize: 13, color: T.muted }}>{tr[m.id].label}, translated by Aria</span>{tr[m.id].text}</p>}
              {m.kind === 'must' && !m.removed && !m.mine && (m.confirmed ? <p style={{ margin: '8px 0 0', fontSize: 14, fontWeight: 600, color: T.deep }}>✓ You confirmed you read this</p> : <Btn style={{ width: '100%', marginTop: 10 }} busy={busy === 'c' + m.id} onClick={async () => { if ((await act('c' + m.id, { do: 'confirm', id: m.id })).ok) await get() }}>I have read this</Btn>)}
              {m.seen && <p style={{ margin: '8px 0 0', fontSize: 14, color: T.ink, lineHeight: 1.45 }}><b>{m.seen.done.length} confirmed.</b> {m.seen.waiting.length ? `Waiting for: ${m.seen.waiting.join(', ')}.` : 'Everyone has.'}</p>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 2, justifyContent: m.mine ? 'flex-end' : 'flex-start' }}>
              <span style={{ fontSize: 13, color: T.muted, padding: '0 6px' }}>{when(m.at)}</span>
              {!m.removed && !m.mine && m.body && !(m.kind === 'photo' && m.body === 'Photo') && !tr[m.id] && <button type="button" style={link} disabled={busy === 't' + m.id} onClick={() => void translate(m.id, lang)}>{busy === 't' + m.id ? 'Translating…' : 'Translate'}</button>}
              {m.can_remove && (menu === m.id ? <button type="button" style={{ ...link, color: T.red }} onClick={async () => { setMenu(null); if ((await act('r' + m.id, { do: 'remove', id: m.id })).ok) await get() }}>Remove for everyone</button> : <button type="button" aria-label="More for this message" style={{ ...link, minWidth: 44 }} onClick={() => setMenu(m.id)}>⋯</button>)}
            </div>
          </article>
        ))}
      </div>
      {err && <Note>{err}</Note>}
      <div style={{ position: 'sticky', bottom: owner ? 0 : 'calc(72px + env(safe-area-inset-bottom))', background: T.bg, padding: '8px 0', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <CatchInput ref={file} hidden label="Photo for the chat" accept="image/*" busy={busy === 'photo'} onChange={e => { const f = e.target.files?.[0]; void photo(f); e.target.value = '' }} />
        <button type="button" aria-label="Add a photo" disabled={busy === 'photo'} onClick={() => file.current?.click()} style={{ ...pill(false), width: 48, height: 48, padding: 0, flexShrink: 0, fontSize: 20 }}>{busy === 'photo' ? '…' : '📷'}</button>
        <textarea aria-label="Message" rows={1} value={text} onChange={e => setText(e.target.value.slice(0, 2000))} placeholder={`Message ${thread.name}`} style={{ ...FIELD, flex: 1, minWidth: 0, maxHeight: 140, resize: 'none' }} />
        <Btn disabled={!text.trim()} busy={busy === 'say'} onClick={() => void say()}>Send</Btn>
      </div>
      <div ref={foot} style={{ scrollMarginBottom: 160 }} />
      {pick && <Sheet title="Your language" onClose={() => setPick(null)}><p style={{ fontSize: 15, color: T.muted, margin: '0 0 12px', lineHeight: 1.45 }}>Translate will use this from now on. The original message always stays.</p><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{CHAT_LANGUAGES.map(l => <button type="button" key={l.code} aria-pressed={lang === l.code} onClick={() => void choose(l.code)} style={pill(lang === l.code)}>{l.label}</button>)}</div></Sheet>}
    </div>
  )
}

function Poll({ p, act, onDone }: { p: PollView; act: Act; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(''), total = Math.max(1, p.voted), shut = !!p.closes_at && Date.parse(p.closes_at) <= Date.now()
  const go = async (k: string, body: Record<string, unknown>) => { setBusy(k); await act(body); await onDone(); setBusy('') }
  return (
    <Card style={{ marginBottom: 10 }}>
      <b style={{ fontSize: 16, color: T.ink }}>{p.title}</b>{p.decision && <p style={{ margin: '3px 0 0', fontSize: 14, color: T.deep, fontWeight: 600 }}>The owner will do what wins.</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>{p.options.map(o => p.mine || shut
        ? <div key={o.key} style={{ position: 'relative', overflow: 'hidden', borderRadius: 12, border: '1px solid ' + (p.mine === o.key ? T.deep : T.line), padding: '11px 13px', fontSize: 15, color: T.ink }}><span aria-hidden="true" style={{ position: 'absolute', inset: 0, width: `${((o.votes ?? 0) / total) * 100}%`, background: T.tint }} /><span style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', gap: 10 }}><span>{p.mine === o.key ? '✓ ' : ''}{o.label}</span><b>{o.votes ?? 0}</b></span></div>
        : <Btn key={o.key} kind="plain" busy={busy === o.key} onClick={() => void go(o.key, { do: 'vote', id: p.id, option: o.key })}>{o.label}</Btn>)}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 8, fontSize: 13.5, color: T.muted }}><span>{p.voted} voted{p.closes_at ? shut ? ', voting has ended' : `, open until ${when(p.closes_at)}` : ''}</span>{p.can_close && <button type="button" style={link} disabled={busy === 'x'} onClick={() => void go('x', { do: 'close_poll', id: p.id })}>Close and post the result</button>}</div>
    </Card>
  )
}
function Mood({ act, onDone }: { act: Act; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  return <><Title>How was this week?</Title><Card><div style={{ display: 'flex', gap: 8 }}>{MOODS.map(([n, face, word]) => <button type="button" key={n} disabled={busy} onClick={async () => { setBusy(true); if ((await act({ do: 'mood', score: n })).ok) onDone(); setBusy(false) }} style={{ ...pill(false), flex: 1, minHeight: 68, padding: 0, fontSize: 13.5 }}><span style={{ display: 'block', fontSize: 24 }}>{face}</span>{word}</button>)}</div><p style={{ margin: '10px 0 0', fontSize: 13.5, color: T.muted, lineHeight: 1.45 }}>No name is kept with your answer. The team’s average shows after the week ends, and only if four or more people answered.</p></Card></>
}
function NewGroup({ people, err, act, onClose, onMade }: { people: ChatHome['people']; err: string; act: Act; onClose: () => void; onMade: (id: string, name: string) => void }) {
  const [name, setName] = useState(''), [who, setWho] = useState<string[]>([]), [busy, setBusy] = useState(false)
  return <Sheet title="New group" onClose={onClose}><Label text="Name"><input value={name} onChange={e => setName(e.target.value.slice(0, 60))} placeholder="Weekend crew" style={FIELD} /></Label><Group text="Who is in it"><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{people.map(p => <button type="button" key={p.id} aria-pressed={who.includes(p.id)} onClick={() => setWho(w => (w.includes(p.id) ? w.filter(x => x !== p.id) : [...w, p.id]))} style={pill(who.includes(p.id))}>{p.name}</button>)}</div></Group><Btn style={{ width: '100%', marginTop: 16 }} disabled={!name.trim() || !who.length} busy={busy} onClick={async () => { setBusy(true); const r = await act({ do: 'group', name, members: who }); setBusy(false); if (r.ok) onMade(String(r.data.id), name.trim()) }}>Make the group</Btn>{err && <Note>{err}</Note>}</Sheet>
}
function NewPoll({ owner, err, act, onClose, onDone }: { owner: boolean; err: string; act: Act; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(''), [o, setO] = useState(['', '', '', '']), [days, setDays] = useState(2), [decision, setDecision] = useState(false), [busy, setBusy] = useState(false)
  return <Sheet title="New poll" onClose={onClose}><Label text="Question"><input value={title} onChange={e => setTitle(e.target.value.slice(0, 140))} placeholder="Christmas lunch: Monday or Tuesday?" style={FIELD} /></Label>{o.map((v, i) => <Label key={i} text={`Answer ${i + 1}${i > 1 ? ' (optional)' : ''}`}><input value={v} onChange={e => setO(x => x.map((y, k) => (k === i ? e.target.value.slice(0, 60) : y)))} style={FIELD} /></Label>)}<Group text="Open for"><div style={{ display: 'flex', gap: 8 }}>{[1, 2, 7].map(n => <button type="button" key={n} aria-pressed={days === n} onClick={() => setDays(n)} style={{ ...pill(days === n), flex: 1 }}>{n === 1 ? '1 day' : n + ' days'}</button>)}</div></Group>{owner && <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 48, marginTop: 12, fontSize: 15, color: T.ink }}><input type="checkbox" checked={decision} onChange={e => setDecision(e.target.checked)} style={{ width: 22, height: 22 }} />I will do what wins, and staff are told so</label>}<Btn style={{ width: '100%', marginTop: 16 }} disabled={!title.trim() || o.filter(x => x.trim()).length < 2} busy={busy} onClick={async () => { setBusy(true); const r = await act({ do: 'poll', title, options: o.filter(x => x.trim()), days, decision }); setBusy(false); if (r.ok) onDone() }}>Start the poll</Btn>{err && <Note>{err}</Note>}</Sheet>
}
function Kudos({ people, err, act, onClose, onDone }: { people: ChatHome['people']; err: string; act: Act; onClose: () => void; onDone: () => void }) {
  const [to, setTo] = useState(''), [words, setWords] = useState(''), [busy, setBusy] = useState(false)
  return <Sheet title="Say thanks" onClose={onClose}><p style={{ fontSize: 15, color: T.muted, margin: 0, lineHeight: 1.45 }}>One a day, so it means something. Everyone sees it.</p><Group text="To"><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{people.map(p => <button type="button" key={p.id} aria-pressed={to === p.id} onClick={() => setTo(p.id)} style={pill(to === p.id)}>{p.name}</button>)}</div></Group><Label text="For what (optional)"><input value={words} onChange={e => setWords(e.target.value.slice(0, 200))} placeholder="covering the lunch rush" style={FIELD} /></Label><Btn style={{ width: '100%', marginTop: 16 }} disabled={!to} busy={busy} onClick={async () => { setBusy(true); const r = await act({ do: 'kudos', to, words }); setBusy(false); if (r.ok) onDone() }}>Say thanks</Btn>{err && <Note>{err}</Note>}</Sheet>
}
function Must({ err, act, onClose, onDone }: { err: string; act: Act; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(''), [text, setText] = useState(''), [busy, setBusy] = useState(false)
  return <Sheet title="Must-read for everyone" onClose={onClose}><p style={{ fontSize: 15, color: T.muted, margin: 0, lineHeight: 1.45 }}>Each person taps “I have read this”. You see who has and who hasn’t. It is in the app only: nobody is texted.</p><Label text="Title"><input value={title} onChange={e => setTitle(e.target.value.slice(0, 120))} placeholder="New closing steps" style={FIELD} /></Label><Label text="Message"><textarea rows={5} value={text} onChange={e => setText(e.target.value.slice(0, 2000))} style={{ ...FIELD, resize: 'vertical' }} /></Label><Btn style={{ width: '100%', marginTop: 16 }} disabled={!title.trim() || !text.trim()} busy={busy} onClick={async () => { setBusy(true); const r = await act({ do: 'say', thread: 'team', text, must: title, id: newId() }); setBusy(false); if (r.ok) onDone() }}>Post it</Btn>{err && <Note>{err}</Note>}</Sheet>
}
