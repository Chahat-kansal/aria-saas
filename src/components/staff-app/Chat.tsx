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
import type { Phrase } from '@/lib/staff/portal-words'
import { smallPhoto } from './small-jpeg'
import { useWords } from './words'
import { Btn, Card, Failed, fs, FIELD, Group, Label, Note, Own, PageTop, send, Sheet, Skeleton, T, Title } from './ui'

const link: React.CSSProperties = { minHeight: 44, padding: '0 8px', background: 'none', border: 'none', color: T.deep, fontSize: fs(14), fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
export const Dot = ({ name, color, size = 40 }: { name: string; color: string; size?: number }) => <span aria-hidden="true" style={{ width: size, height: size, borderRadius: size / 2, background: color, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.4, fontWeight: 700, flexShrink: 0 }}>{name.slice(0, 1)}</span>
const pill = (on: boolean): React.CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: fs(15), fontFamily: 'inherit', cursor: 'pointer', background: on ? T.deep : '#fff', color: on ? '#fff' : T.ink, border: '1px solid ' + (on ? T.deep : T.rim) })
const MOODS: ReadonlyArray<readonly [number, string, Phrase]> = [[4, '😀', 'Great'], [3, '🙂', 'Good'], [2, '😕', 'Not great'], [1, '😞', 'Rough']]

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
  const { w, day, at } = useWords()
  const act = useCallback(async (body: Record<string, unknown>) => { setErr(''); setSaid(''); const r = await send(url, 'POST', body); if (!r.ok) setErr(r.error); return r }, [url])
  const shut = useCallback(() => { setSheet(null); setErr('') }, [])

  if (state === 'denied') return <Card style={{ marginTop: 40 }}><p style={{ margin: 0, fontSize: fs(16), color: T.ink, lineHeight: 1.5 }}>{owner ? 'This page is for the owner. Sign in with the owner’s login.' : w('Your login isn’t on a team yet. Ask your manager for an invite.')}</p></Card>
  if (!d) return state === 'failed' ? <div style={{ marginTop: 40 }}><Failed what={w('The chat')} onTry={() => void load()} /></div> : <Skeleton blocks={[60, 78, 78, 78]} />
  if (open) return <Thread key={open.key} start={about} url={url} join={join} thread={open} owner={owner} lang={d.language} onLang={l => setD({ ...d, language: l })} onBack={() => { setAbout(''); setOpen(null) }} />

  const row = (t: ThreadRow, i: number) => (
    <button type="button" key={t.key} onClick={() => setOpen({ key: t.key, name: t.name })} style={{ display: 'flex', width: '100%', gap: 12, alignItems: 'center', minHeight: 68, padding: '10px 16px', background: 'none', border: 'none', borderTop: i ? '1px solid ' + T.line : 'none', textAlign: 'start', fontFamily: 'inherit', cursor: 'pointer' }}>
      <Dot name={t.key === 'team' ? '★' : t.name} color={t.key === 'team' ? T.deep : d.people.find(p => 'dm:' + p.id === t.key)?.color ?? T.muted} />
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: fs(16), fontWeight: 600, color: T.ink }}>{t.key === 'team' ? w('Everyone') : <Own>{t.name}</Own>}</span><span style={{ display: 'block', fontSize: fs(14), color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.last ? `${t.last_from === 'You' ? w('You') : t.last_from}: ${t.last}` : w('Nothing said yet')}</span>{t.must > 0 && <span style={{ display: 'block', fontSize: fs(14), fontWeight: 600, color: T.red }}>{w('{n} to read and confirm', { n: t.must })}</span>}</span>
      {t.unread > 0 && <span aria-label={w('{n} new', { n: t.unread })} style={{ minWidth: 26, height: 26, borderRadius: 10, padding: '0 7px', background: T.deep, color: '#fff', fontSize: fs(14), fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{t.unread}</span>}
    </button>
  )
  return (
    <div>
      <PageTop title={w('Team chat')} sub={w('Everyone, groups and one-to-one. Tap Translate on any message to read it in your language.')} />
      {owner && <a href="/dashboard/staff" style={{ ...link, display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginTop: -10 }}>‹ Staff page</a>}
      {said && <Note tone="good">{said}</Note>}{err && !sheet && <Note>{err}</Note>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '10px 0 14px' }}>
        <Btn style={{ minHeight: 44 }} onClick={() => setSheet('new')}>{w('New chat')}</Btn>
        {owner && <Btn kind="soft" style={{ minHeight: 44 }} onClick={() => setSheet('must')}>Must-read</Btn>}
        <Btn kind="plain" style={{ minHeight: 44 }} onClick={() => setSheet('poll')}>{w('Poll')}</Btn>
        <Btn kind="plain" style={{ minHeight: 44 }} onClick={() => setSheet('kudos')}>{w('Say thanks')}</Btn>
      </div>
      <Card style={{ padding: 0 }}>{d.threads.map(row)}</Card>

      {d.polls.length > 0 && <><Title>{w('Polls')}</Title>{d.polls.map(p => <Poll key={p.id} p={p} act={act} onDone={load} />)}</>}
      {d.mood.ask && <Mood act={act} onDone={() => { setSaid(w('Thanks. No name is kept with your answer.')); void load() }} />}
      {d.mood.weeks.length > 0 ? <><Title>{w('How the team’s weeks were')}</Title><Card>{d.mood.weeks.map(x => <p key={x.week_start} style={{ margin: '4px 0', fontSize: fs(15), color: T.ink }}>{w('Week of {day}', { day: day(x.week_start) })}: <b>{w('{n} out of 4', { n: x.avg_score.toFixed(1) })}</b><span style={{ color: T.muted }}>, {w('{n} answers', { n: x.responses })}</span></p>)}<p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>{w('Shown after the week ends, and only when four or more people answered. No names are kept.')}</p></Card></>
        : owner && <p style={{ margin: '18px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.5 }}>Staff are asked once a week how it was, with no names. You see it after the week ends, once four or more people have answered.</p>}

      {owner && d.thanks === null && <p style={{ margin: '18px 0 0', fontSize: fs(14), color: T.muted }}>Thanks between staff could not be loaded just now.</p>}
      {!!d.thanks?.length && <div data-thanks><Title>Thanks between staff</Title><Card>{d.thanks.map((t, i) => <div key={t.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', borderTop: i ? '1px solid ' + T.line : 'none', padding: i ? '12px 0 0' : 0, marginTop: i ? 12 : 0 }}><p style={{ flex: 1, minWidth: 0, margin: 0, fontSize: fs(15), lineHeight: 1.45, color: T.ink, overflowWrap: 'anywhere' }}>{t.body}<span style={{ display: 'block', fontSize: fs(14), color: T.muted }}>{t.from} to {t.to}, {at(t.at)}</span></p><Btn kind="plain" style={{ minHeight: 44 }} onClick={async () => { if (confirm('Take this thank-you down? Neither of them will see it any more.') && (await act({ do: 'remove', id: t.id })).ok) { setSaid('Taken down.'); void load() } }}>Remove</Btn></div>)}</Card></div>}

      {sheet === 'new' && <NewChat people={d.people} onClose={shut} onPick={(key, name) => { shut(); setOpen({ key, name }) }} onGroup={() => setSheet('group')} />}
      {sheet === 'group' && <NewGroup people={d.people} err={err} onClose={shut} act={act} onMade={(id, name) => { shut(); setOpen({ key: 'group:' + id, name }) }} />}
      {sheet === 'poll' && <NewPoll owner={d.owner} err={err} onClose={shut} act={act} onDone={() => { shut(); setSaid(w('Poll started. Everyone can vote here.')); void load() }} />}
      {sheet === 'kudos' && <Kudos people={d.people} err={err} onClose={shut} act={act} onDone={only => { shut(); setSaid(only ? w('Thanks sent.') : w('Thanks posted to everyone.')); void load() }} />}
      {sheet === 'must' && <Must err={err} onClose={shut} act={act} onDone={() => { shut(); setSaid('Posted. Open Everyone to see who has confirmed.'); void load() }} />}
    </div>
  )
}
export type Act = (body: Record<string, unknown>) => Promise<{ ok: boolean; error: string; data: Record<string, unknown> }>

export function NewChat({ people, onClose, onPick, onGroup }: { people: ChatHome['people']; onClose: () => void; onPick: (key: string, name: string) => void; onGroup: () => void }) {
  const { w } = useWords()
  return <Sheet title={w('New chat')} onClose={onClose}>{people.map(p => <button type="button" key={p.id} onClick={() => onPick('dm:' + p.id, p.name)} style={{ display: 'flex', width: '100%', gap: 12, alignItems: 'center', minHeight: 56, background: 'none', border: 'none', borderTop: '1px solid ' + T.line, fontFamily: 'inherit', fontSize: fs(16), color: T.ink, textAlign: 'start', cursor: 'pointer' }}><Dot name={p.name} color={p.color} size={36} />{p.name}</button>)}{!people.length && <p style={{ fontSize: fs(15), color: T.muted }}>{w('Nobody else is on the team yet.')}</p>}<Btn kind="soft" style={{ width: '100%', marginTop: 14 }} onClick={onGroup}>{w('Make a group')}</Btn></Sheet>
}

export function Thread({ start = '', url, join, thread, owner, lang, onLang, onBack }: { start?: string; url: string; join: string; thread: { key: string; name: string }; owner: boolean; lang: string | null; onLang: (l: string) => void; onBack: () => void }) {
  const [list, setList] = useState<ChatMessage[] | null>(null), [more, setMore] = useState(false), [members, setMembers] = useState<string[]>([]), [text, setText] = useState(start), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [tr, setTr] = useState<Record<string, { text: string; label: string }>>({}), [pick, setPick] = useState<string | null>(null), [menu, setMenu] = useState<string | null>(null)
  const { w, at } = useWords()
  const foot = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null), pending = useRef<{ text: string; id: string } | null>(null), count = useRef(0)
  const get = useCallback(async (before?: string) => {
    try {
      const r = await fetch(`${url}${join}thread=${encodeURIComponent(thread.key)}${before ? '&before=' + encodeURIComponent(before) : ''}`), j = await r.json() as { messages: ChatMessage[]; more: boolean; members: string[]; error?: string }
      if (!r.ok) { setErr(j.error ?? w('{what} could not be loaded.', { what: w('The chat') })); return }
      setErr('')
      // Older pages already on screen stay; the newest page replaces what it overlaps.
      setList(was => (before ? [...j.messages, ...(was ?? [])] : [...(was ?? []).filter(m => j.messages.length > 0 && m.at < j.messages[0].at), ...j.messages]))
      if (before || !count.current) setMore(j.more)
      setMembers(j.members)
    } catch { setErr(w('No connection. Showing what loaded last.')) }
  }, [url, join, thread.key, w])
  useEffect(() => { void get(); const t = setInterval(() => { if (document.visibilityState === 'visible') void get() }, 8_000); return () => clearInterval(t) }, [get])
  const last = list?.at(-1)?.id
  useEffect(() => { count.current = list?.length ?? 0; if (last) foot.current?.scrollIntoView({ block: 'end' }) // only when something new arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last])
  const act = async (key: string, body: Record<string, unknown>) => { setBusy(key); setErr(''); const r = await send(url, 'POST', body, body.do === 'translate' ? 35_000 : undefined); setBusy(''); if (!r.ok) setErr(r.error); return r }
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
    if (!small) { setBusy(''); setErr(w('That photo could not be opened. Try another one.')); return }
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
        <button type="button" onClick={onBack} aria-label={w('Back')} style={{ ...link, fontSize: fs(24), width: 44 }}>‹</button>
        <h1 data-testid="page-title" style={{ flex: 1, minWidth: 0, fontSize: fs(24), lineHeight: 1.2, overflowWrap: 'anywhere', fontWeight: 700, color: T.ink, margin: 0 }}>{thread.key === 'team' ? w('Everyone') : <Own>{thread.name}</Own>}{members.length > 0 && <span style={{ display: 'block', fontSize: fs(14), fontWeight: 400, color: T.muted }}>{members.join(', ')}</span>}</h1>
        <button type="button" onClick={() => setPick('set')} style={link}>{CHAT_LANGUAGES.find(l => l.code === lang)?.label ?? w('Language')}</button>
      </header>
      {more && list && <Btn kind="plain" style={{ width: '100%', margin: '10px 0' }} onClick={() => void get(list[0].at)}>{w('Earlier messages')}</Btn>}
      {!list && !err && <Skeleton blocks={[64, 64, 64]} />}
      {list?.length === 0 && <p style={{ color: T.muted, fontSize: fs(15), textAlign: 'center', margin: '30px 0' }}>{w('Nothing here yet. Say hello.')}{thread.key.startsWith('dm:') && <><br />{w('Only the two of you see this in the app.')}</>}</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 0' }}>
        {list?.map(m => (
          <article key={m.id} style={{ alignSelf: m.kind === 'must' || m.kind === 'result' ? 'stretch' : m.mine ? 'flex-end' : 'flex-start', maxWidth: m.kind === 'must' || m.kind === 'result' ? '100%' : '86%', minWidth: 0 }}>
            <div style={{ background: m.removed ? 'transparent' : m.kind === 'must' ? T.redTint : m.kind === 'kudos' || m.kind === 'result' ? T.amberTint : m.mine ? '#dcebe1' : '#fff', border: '1px solid ' + (m.kind === 'must' && !m.removed ? T.red : T.line), borderRadius: 16, padding: '9px 13px' }}>
              {!m.mine && <div style={{ fontSize: fs(14), fontWeight: 700, color: T.deep }}><Own>{m.from_name}</Own>{m.kind === 'handover' ? ', ' + w('handover') : ''}</div>}
              {m.kind === 'must' && !m.removed && <div style={{ fontSize: fs(14), fontWeight: 700, color: T.red }}>{w('Must read')}{m.title ? ': ' + m.title : ''}</div>}
              {m.kind === 'text' && m.title && <div style={{ fontSize: fs(15.5), fontWeight: 700, color: T.ink }}>{m.title}</div>}
              {/* eslint-disable-next-line @next/next/no-img-element -- a private one-off link, not a site image */}
              {m.photo && <a href={m.photo} target="_blank" rel="noreferrer"><img src={m.photo} alt={m.body} style={{ display: 'block', width: '100%', maxHeight: 300, objectFit: 'cover', borderRadius: 11, margin: '4px 0' }} /></a>}
              <p style={{ margin: 0, fontSize: fs(16), lineHeight: 1.45, color: m.removed ? T.muted : T.ink, fontStyle: m.removed ? 'italic' : 'normal', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.removed ? w('Message removed') : <Own>{m.body}</Own>}</p>
              {tr[m.id] && <p dir="auto" style={{ margin: '7px 0 0', paddingTop: 7, borderTop: '1px solid rgba(45,82,64,.18)', fontSize: fs(16), lineHeight: 1.45, color: T.ink, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><span style={{ display: 'block', fontSize: fs(14), color: T.muted }}>{tr[m.id].label}, {w('translated by Aria')}</span>{tr[m.id].text}</p>}
              {m.kind === 'must' && !m.removed && !m.mine && (m.confirmed ? <p style={{ margin: '8px 0 0', fontSize: fs(14), fontWeight: 600, color: T.deep }}>✓ {w('You confirmed you read this')}</p> : <Btn style={{ width: '100%', marginTop: 10 }} busy={busy === 'c' + m.id} onClick={async () => { if ((await act('c' + m.id, { do: 'confirm', id: m.id })).ok) await get() }}>{w('I have read this')}</Btn>)}
              {m.seen && <p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.ink, lineHeight: 1.45 }}><b>{m.seen.done.length} confirmed.</b> {m.seen.waiting.length ? `Waiting for: ${m.seen.waiting.join(', ')}.` : 'Everyone has.'}</p>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 2, justifyContent: m.mine ? 'flex-end' : 'flex-start' }}>
              <span style={{ fontSize: fs(14), color: T.muted, padding: '0 6px' }}>{at(m.at)}</span>
              {!m.removed && !m.mine && m.body && !(m.kind === 'photo' && m.body === 'Photo') && !tr[m.id] && <button type="button" style={link} disabled={busy === 't' + m.id} onClick={() => void translate(m.id, lang)}>{busy === 't' + m.id ? w('Translating…') : w('Translate')}</button>}
              {m.can_remove && (menu === m.id ? <button type="button" style={{ ...link, color: T.red }} onClick={async () => { setMenu(null); if ((await act('r' + m.id, { do: 'remove', id: m.id })).ok) await get() }}>{w('Remove for everyone')}</button> : <button type="button" aria-label={w('More for this message')} style={{ ...link, minWidth: 44 }} onClick={() => setMenu(m.id)}>⋯</button>)}
            </div>
          </article>
        ))}
      </div>
      {err && <Note>{err}</Note>}
      <div style={{ position: 'sticky', bottom: owner ? 0 : 'calc(72px + env(safe-area-inset-bottom))', background: T.bg, padding: '8px 0', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <CatchInput ref={file} hidden label={w('Photo for the chat')} accept="image/*" busy={busy === 'photo'} onChange={e => { const f = e.target.files?.[0]; void photo(f); e.target.value = '' }} />
        <button type="button" aria-label={w('Add a photo')} disabled={busy === 'photo'} onClick={() => file.current?.click()} style={{ ...pill(false), width: 48, height: 48, padding: 0, flexShrink: 0, fontSize: fs(20) }}>{busy === 'photo' ? '…' : '📷'}</button>
        <textarea aria-label={w('Message')} rows={1} value={text} onChange={e => setText(e.target.value.slice(0, 2000))} placeholder={w('Message')} style={{ ...FIELD, flex: 1, minWidth: 0, maxHeight: 140, resize: 'none' }} />
        <Btn disabled={!text.trim()} busy={busy === 'say'} onClick={() => void say()}>{w('Send')}</Btn>
      </div>
      <div ref={foot} style={{ scrollMarginBottom: 160 }} />
      {pick && <Sheet title={w('Your language')} onClose={() => setPick(null)}><p style={{ fontSize: fs(15), color: T.muted, margin: '0 0 12px', lineHeight: 1.45 }}>{w('Translate will use this from now on. The original message always stays.')}</p><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{CHAT_LANGUAGES.map(l => <button type="button" key={l.code} aria-pressed={lang === l.code} onClick={() => void choose(l.code)} style={pill(lang === l.code)}>{l.label}</button>)}</div></Sheet>}
    </div>
  )
}

export function Poll({ p, act, onDone }: { p: PollView; act: Act; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(''), total = Math.max(1, p.voted), shut = !!p.closes_at && Date.parse(p.closes_at) <= Date.now()
  const { w, at } = useWords()
  const go = async (k: string, body: Record<string, unknown>) => { setBusy(k); await act(body); await onDone(); setBusy('') }
  return (
    <Card style={{ marginBottom: 10 }}>
      <b style={{ fontSize: fs(16), color: T.ink }}><Own>{p.title}</Own></b>{p.decision && <p style={{ margin: '3px 0 0', fontSize: fs(14), color: T.deep, fontWeight: 600 }}>{w('The owner will do what wins.')}</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>{p.options.map(o => p.mine || shut
        ? <div key={o.key} style={{ position: 'relative', overflow: 'hidden', borderRadius: 12, border: '1px solid ' + (p.mine === o.key ? T.deep : T.line), padding: '11px 13px', fontSize: fs(15), color: T.ink }}><span aria-hidden="true" style={{ position: 'absolute', inset: 0, width: `${((o.votes ?? 0) / total) * 100}%`, background: T.tint }} /><span style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', gap: 10 }}><span>{p.mine === o.key ? '✓ ' : ''}<Own>{o.label}</Own></span><b>{o.votes ?? 0}</b></span></div>
        : <Btn key={o.key} kind="plain" busy={busy === o.key} onClick={() => void go(o.key, { do: 'vote', id: p.id, option: o.key })}><Own>{o.label}</Own></Btn>)}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 8, fontSize: fs(14), color: T.muted }}><span>{w('{n} voted', { n: p.voted })}{p.closes_at ? ', ' + (shut ? w('voting has ended') : w('open until {time}', { time: at(p.closes_at) })) : ''}</span>{p.can_close && <button type="button" style={link} disabled={busy === 'x'} onClick={() => void go('x', { do: 'close_poll', id: p.id })}>Close and post the result</button>}</div>
    </Card>
  )
}
export function Mood({ act, onDone }: { act: Act; onDone: () => void }) {
  const [busy, setBusy] = useState(false), { w } = useWords()
  return <><Title>{w('How was this week?')}</Title><Card><div style={{ display: 'flex', gap: 8 }}>{MOODS.map(([n, face, word]) => <button type="button" key={n} disabled={busy} onClick={async () => { setBusy(true); if ((await act({ do: 'mood', score: n })).ok) onDone(); setBusy(false) }} style={{ ...pill(false), flex: 1, minHeight: 68, padding: 0, fontSize: fs(14) }}><span style={{ display: 'block', fontSize: fs(24) }}>{face}</span>{w(word)}</button>)}</div><p style={{ margin: '10px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>{w('No name is kept with your answer. The team’s average shows after the week ends, and only if four or more people answered.')}</p></Card></>
}
export function NewGroup({ people, err, act, onClose, onMade }: { people: ChatHome['people']; err: string; act: Act; onClose: () => void; onMade: (id: string, name: string) => void }) {
  const [name, setName] = useState(''), [who, setWho] = useState<string[]>([]), [busy, setBusy] = useState(false), { w } = useWords()
  return <Sheet title={w('New group')} onClose={onClose}><Label text={w('Name of the group')}><input value={name} onChange={e => setName(e.target.value.slice(0, 60))} style={FIELD} /></Label><Group text={w('Who is in it')}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{people.map(p => <button type="button" key={p.id} aria-pressed={who.includes(p.id)} onClick={() => setWho(v => (v.includes(p.id) ? v.filter(x => x !== p.id) : [...v, p.id]))} style={pill(who.includes(p.id))}>{p.name}</button>)}</div></Group><Btn style={{ width: '100%', marginTop: 16 }} disabled={!name.trim() || !who.length} busy={busy} onClick={async () => { setBusy(true); const r = await act({ do: 'group', name, members: who }); setBusy(false); if (r.ok) onMade(String(r.data.id), name.trim()) }}>{w('Make the group')}</Btn>{err && <Note>{err}</Note>}</Sheet>
}
export function NewPoll({ owner, err, act, onClose, onDone }: { owner: boolean; err: string; act: Act; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(''), [o, setO] = useState(['', '', '', '']), [days, setDays] = useState(2), [decision, setDecision] = useState(false), [busy, setBusy] = useState(false), { w } = useWords()
  return <Sheet title={w('New poll')} onClose={onClose}><Label text={w('Question')}><input value={title} onChange={e => setTitle(e.target.value.slice(0, 140))} style={FIELD} /></Label>{o.map((v, i) => <Label key={i} text={w(i > 1 ? 'Answer {n} (optional)' : 'Answer {n}', { n: i + 1 })}><input value={v} onChange={e => setO(x => x.map((y, k) => (k === i ? e.target.value.slice(0, 60) : y)))} style={FIELD} /></Label>)}<Group text={w('Open for')}><div style={{ display: 'flex', gap: 8 }}>{[1, 2, 7].map(n => <button type="button" key={n} aria-pressed={days === n} onClick={() => setDays(n)} style={{ ...pill(days === n), flex: 1 }}>{n === 1 ? w('1 day') : w('{n} days', { n })}</button>)}</div></Group>{owner && <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 48, marginTop: 12, fontSize: fs(15), color: T.ink }}><input type="checkbox" checked={decision} onChange={e => setDecision(e.target.checked)} style={{ width: 22, height: 22 }} />I will do what wins, and staff are told so</label>}<Btn style={{ width: '100%', marginTop: 16 }} disabled={!title.trim() || o.filter(x => x.trim()).length < 2} busy={busy} onClick={async () => { setBusy(true); const r = await act({ do: 'poll', title, options: o.filter(x => x.trim()), days, decision }); setBusy(false); if (r.ok) onDone() }}>{w('Start the poll')}</Btn>{err && <Note>{err}</Note>}</Sheet>
}
export function Kudos({ people, err, act, onClose, onDone }: { people: ChatHome['people']; err: string; act: Act; onClose: () => void; onDone: (only: boolean) => void }) {
  const [to, setTo] = useState(''), [words, setWords] = useState(''), [only, setOnly] = useState(true), [busy, setBusy] = useState(false), { w } = useWords()
  return <Sheet title={w('Say thanks')} onClose={onClose}><p style={{ fontSize: fs(15), color: T.muted, margin: 0, lineHeight: 1.45 }}>{w('One a day, so it means something.')}</p><Group text={w('To')}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{people.map(p => <button type="button" key={p.id} aria-pressed={to === p.id} onClick={() => setTo(p.id)} style={pill(to === p.id)}>{p.name}</button>)}</div></Group><Group text={w('Who sees it')}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><button type="button" aria-pressed={only} onClick={() => setOnly(true)} style={pill(only)}>{w('Just the two of you')}</button><button type="button" aria-pressed={!only} onClick={() => setOnly(false)} style={pill(!only)}>{w('Everyone')}</button></div></Group>{only && <p style={{ fontSize: fs(14), color: T.muted, margin: '8px 0 0', lineHeight: 1.45 }}>{w('Your manager can see it too, and can take it down.')}</p>}<Label text={w('For what (optional)')}><input value={words} onChange={e => setWords(e.target.value.slice(0, 200))} style={FIELD} /></Label><Btn style={{ width: '100%', marginTop: 16 }} disabled={!to} busy={busy} onClick={async () => { setBusy(true); const r = await act({ do: 'kudos', to, words, only }); setBusy(false); if (r.ok) onDone(only) }}>{w('Say thanks')}</Btn>{err && <Note>{err}</Note>}</Sheet>
}
function Must({ err, act, onClose, onDone }: { err: string; act: Act; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(''), [text, setText] = useState(''), [busy, setBusy] = useState(false)
  return <Sheet title="Must-read for everyone" onClose={onClose}><p style={{ fontSize: fs(15), color: T.muted, margin: 0, lineHeight: 1.45 }}>Each person taps “I have read this”. You see who has and who hasn’t. It is in the app only: nobody is texted.</p><Label text="Title"><input value={title} onChange={e => setTitle(e.target.value.slice(0, 120))} placeholder="New closing steps" style={FIELD} /></Label><Label text="Message"><textarea rows={5} value={text} onChange={e => setText(e.target.value.slice(0, 2000))} style={{ ...FIELD, resize: 'vertical' }} /></Label><Btn style={{ width: '100%', marginTop: 16 }} disabled={!title.trim() || !text.trim()} busy={busy} onClick={async () => { setBusy(true); const r = await act({ do: 'say', thread: 'team', text, must: title, id: newId() }); setBusy(false); if (r.ok) onDone() }}>Post it</Btn>{err && <Note>{err}</Note>}</Sheet>
}
