'use client'
/**
 * TEAM-5 — writing to staff, in one place. There were four: this page (which texted everybody when nobody was picked), Announcements, Team chat
 * and notices. Say who it is for, see how it goes and to how many, then send. Conversations live in Team chat, one tap away.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { saveFetch } from '@/lib/api/save-fetch'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { btn, C, card, field, lab, para, row } from '@/components/staff/hr-ui'
import StaffTranslateHelper from '@/components/staff/StaffTranslateHelper'
import DictateInto from '@/components/voice/DictateInto'

interface Msg { id: string; subject: string | null; body: string; is_broadcast: boolean; created_at: string; sender: { first_name: string; last_name: string } | null; recipient: { first_name: string; last_name: string } | null }
interface Pinned { id: string; title: string; body: string; priority: string; expires_at: string | null; created_at: string }
type To = '' | 'one' | 'all' | 'sms' | 'pin'
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const LEVEL: Record<string, string> = { normal: 'Normal', high: 'Important', urgent: 'Urgent: buzzes at any hour', low: 'Normal' }

export default function StaffMessagesPage() {
  const [msgs, setMsgs] = useState<Msg[] | null | 'failed'>(null), [pins, setPins] = useState<Pinned[] | 'failed'>([]), [reach, setReach] = useState<{ people: number; with_mobile: number } | null>(null), [staff, setStaff] = useState<Array<{ id: string; first_name: string; last_name: string }>>([])
  const [to, setTo] = useState<To>(''), [who, setWho] = useState(''), [subject, setSubject] = useState(''), [body, setBody] = useState(''), [level, setLevel] = useState('normal'), [until, setUntil] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [said, setSaid] = useState('')
  const read = useReader()
  const load = useCallback(async () => {
    try { const j = await read<{ messages?: Msg[]; reach?: { people: number; with_mobile: number } }>('/api/staff/messages', { what: 'your messages', quiet: true }); setMsgs(j.messages ?? []); setReach(j.reach ?? null) } catch { setMsgs(m => (Array.isArray(m) ? m : 'failed')) }
    try { setPins((await read<{ announcements?: Pinned[] }>('/api/staff/announcements', { what: 'your notices', quiet: true })).announcements ?? []) } catch { setPins('failed') }
    try { setStaff((await read<{ members?: Array<{ id: string; first_name: string; last_name: string }> }>('/api/staff/members?status=active', { what: 'your team' })).members ?? []) } catch { /* said as a toast */ }
  }, [read])
  useEffect(() => { void load(); if (new URLSearchParams(window.location.search).get('to') === 'pin') setTo('pin') }, [load])
  useOnDataChanged(() => void load())
  const name = staff.find(s => s.id === who), pick = (v: To) => { setTo(v); setSure(false); setErr(''); setSaid('') }
  const how: Record<Exclude<To, ''>, string> = {
    one: name ? `${name.first_name} gets it in the staff app. Nobody else sees it.` : 'Pick who it is for.',
    all: reach ? `Goes to ${people(reach.people)} in the staff app. No text is sent.` : 'Goes to everyone in the staff app. No text is sent.',
    sms: reach ? `Goes to ${people(reach.people)} in the staff app, and to ${people(reach.with_mobile)} by text message (SMS) as well.${reach.people > reach.with_mobile ? ` No mobile on file for ${people(reach.people - reach.with_mobile)}.` : ''} The text is cut at 140 letters.` : 'How many people this reaches could not be read, so it cannot be texted. Reload the page.',
    pin: 'It stays at the top of everyone’s staff app until the date you pick. No text is sent.',
  }
  const ready = !!to && !!body.trim() && (to !== 'one' || !!who) && (to !== 'pin' || !!subject.trim()) && (to !== 'sms' || !!reach?.with_mobile)
  const send = async () => {
    if (!ready || busy) return
    if (to === 'sms' && !sure) { setSure(true); return }
    setBusy(true); setErr(''); setSaid('')
    const r = await saveFetch(to === 'pin' ? '/api/staff/announcements' : '/api/staff/messages', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(to === 'pin' ? { title: subject, body, priority: level, ...(until ? { expires_at: new Date(until + 'T23:59:00').toISOString() } : {}) }
      : { subject, body, ...(to === 'one' ? { recipient_id: who } : { is_broadcast: true }), ...(to === 'sms' ? { by_sms: true, sms_count: reach!.with_mobile } : {}) }) })
    const j = await r.json().catch(() => ({})) as { error?: string; people?: number; texted?: number; text_failed?: number } | undefined
    setBusy(false); setSure(false)
    if (!r.ok) { setErr(j?.error ?? 'That did not send. Check your connection and try again.'); void load(); return }
    setSaid(to === 'pin' ? 'It is at the top of the staff app now.' : to === 'one' ? `Sent to ${name?.first_name ?? 'them'} in the staff app.` : `Sent to ${people(j?.people ?? 0)} in the staff app.${to === 'sms' ? ` ${people(j?.texted ?? 0)} texted.${j?.text_failed ? ` ${j.text_failed} ${j.text_failed === 1 ? 'text' : 'texts'} did not go.` : ''}` : ''}`)
    setBody(''); setSubject(''); setWho(''); setTo(''); setUntil(''); setLevel('normal'); void load()
  }
  const choice = (v: Exclude<To, ''>, t: string) => <button key={v} type="button" role="radio" aria-checked={to === v} onClick={() => pick(v)} style={{ ...btn(to === v), minHeight: 48, justifyContent: 'flex-start', textAlign: 'left' }}>{t}</button>
  return (
    <div style={{ padding: '20px 16px', maxWidth: 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 10px' }}>Messages</h1><Link href="/staff/team" style={btn()}>Open team chat</Link></div>
      <section aria-label="New message" style={card}>
        <b style={{ fontSize: 16 }}>Who is it for?</b>
        <div role="radiogroup" aria-label="Who is it for" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: 8, marginTop: 8 }}>{choice('one', 'One person')}{choice('all', 'Everyone, in the app')}{choice('sms', 'Everyone, in the app and by text')}{choice('pin', 'A notice that stays up')}</div>
        {to && <>
          {to === 'one' && <label style={lab}>Person<select value={who} onChange={e => setWho(e.target.value)} style={field}><option value="">Pick a person</option>{staff.map(s => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}</select></label>}
          <label style={lab}>{to === 'pin' ? 'Heading' : 'Subject (optional)'}<input value={subject} maxLength={200} onChange={e => { setSubject(e.target.value); setSure(false) }} style={field} /></label>
          <div style={lab}><label htmlFor="staff-message-body">Message</label><div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><textarea id="staff-message-body" rows={4} value={body} onChange={e => { setBody(e.target.value); setSure(false) }} style={{ ...field, resize: 'vertical' }} /><DictateInto value={body} onChange={b => { setBody(b); setSure(false) }} label="Dictate the message" /></div></div>
          {to !== 'pin' && <StaffTranslateHelper text={body} staffMemberId={to === 'one' ? who || null : null} onUse={b => { setBody(b); setSure(false) }} />}
          {to === 'pin' && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label style={lab}>How important<select value={level} onChange={e => setLevel(e.target.value)} style={field}>{(['normal', 'high', 'urgent'] as const).map(k => <option key={k} value={k}>{LEVEL[k]}</option>)}</select></label><label style={lab}>Take it down after (optional)<input type="date" value={until} onChange={e => setUntil(e.target.value)} style={field} /></label></div>}
          <p data-reach style={{ ...para, color: C.text, marginTop: 12 }}>{how[to]}</p>
          {sure && <p role="alert" style={{ ...para, color: C.text, paddingLeft: 10, borderLeft: '3px solid ' + C.amber }}>This texts {people(reach!.with_mobile)} straight away and can&apos;t be taken back.</p>}
          <div style={row}><button type="button" disabled={!ready || busy} style={{ ...btn(true), minHeight: 48, opacity: ready && !busy ? 1 : 0.55 }} onClick={() => void send()}>{busy ? 'Sending…' : sure ? `Yes, text ${people(reach!.with_mobile)}` : to === 'one' ? (name ? `Send to ${name.first_name}` : 'Send') : to === 'all' ? 'Send to everyone' : to === 'sms' ? 'Send and text everyone…' : 'Put it up'}</button>{sure && <button type="button" style={{ ...btn(), minHeight: 48 }} onClick={() => setSure(false)}>Not yet</button>}</div>
        </>}
        {err && <p role="alert" style={{ ...para, color: 'var(--team-bad, #F6A5A0)' }}>{err}</p>}{said && <p role="status" style={{ ...para, color: C.text }}>{said}</p>}
      </section>
      {pins === 'failed' && <p style={para}>Notices could not be loaded.</p>}
      {pins !== 'failed' && pins.length > 0 && <><h2 style={{ fontSize: 16, fontWeight: 700, margin: '18px 0 8px' }}>Notices up now</h2>{pins.map(a => <section key={a.id} style={{ ...card, padding: '12px 14px' }}><b style={{ fontSize: 15 }}>{a.title}</b><span style={{ fontSize: 14, color: C.muted }}>{a.priority === 'urgent' || a.priority === 'high' ? ` · ${a.priority === 'urgent' ? 'Urgent' : 'Important'}` : ''} · {a.expires_at ? `until ${when(a.expires_at)}` : 'no end date'}</span><p style={{ ...para, margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{a.body}</p></section>)}</>}
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: '18px 0 8px' }}>Sent and received</h2>
      {msgs === null && <div aria-busy="true" style={{ height: 120, borderRadius: 12, background: C.card }} />}
      {msgs === 'failed' && <p style={para}>Messages could not be loaded. Reload the page.</p>}
      {Array.isArray(msgs) && !msgs.length && <p style={para}>Nothing yet.</p>}
      {Array.isArray(msgs) && msgs.map(m => <section key={m.id} style={{ ...card, padding: '12px 14px' }}><b style={{ fontSize: 15 }}>{m.sender ? `${m.sender.first_name} ${m.sender.last_name}`.trim() : 'Manager'}</b><span style={{ fontSize: 14, color: C.muted }}> to {m.is_broadcast ? 'everyone' : m.recipient ? `${m.recipient.first_name} ${m.recipient.last_name}`.trim() : 'someone who has left'} · {when(m.created_at)}</span>{m.subject && <p style={{ ...para, margin: '4px 0 0', color: C.text }}>{m.subject}</p>}<p style={{ ...para, margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{m.body}</p></section>)}
    </div>
  )
}
