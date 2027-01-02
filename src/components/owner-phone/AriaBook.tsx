'use client'
/** ARIA-PHONE-9 — her notebook, for him to read and change: how much she asks, what she may do without asking, what he showed her, and everything she did. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Play, Undo2, X } from 'lucide-react'
import AriaFace from '@/components/aria-live/AriaFace'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Did, Undoable } from '@/lib/owner-phone/helper-store'
import { buzz } from '@/lib/owner-phone/motion'
import { didWords, inWords, type Lesson } from '@/lib/owner-phone/teach'
import { ENOUGH, LEVELS_OF_ROPE, ROPE_WORDS, type Rope, type Trusted } from '@/lib/owner-phone/trust'

interface Book { rope: Rope; trust: Trusted[]; lessons: Lesson[]; did: Did[] | null; undo: Undoable[] | null }
function useBook(businessId: string) {
  const [b, setB] = useState<Book | null | 'bad'>(null), [note, setNote] = useState('')
  const read = useCallback(async () => { const r = await saveFetch('/api/owner/helper?business_id=' + encodeURIComponent(businessId), { inline: true }).catch(() => null), j = r?.ok ? await r.json().catch(() => null) as Book | null : null; setB(j ?? 'bad') }, [businessId])
  useEffect(() => { void read() }, [read])
  const send = async (body: object) => { buzz(); setNote(''); const r = await saveFetch('/api/owner/helper', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ...body }) }).catch(() => null); if (!r?.ok) setNote(String((await r?.json().catch(() => null) as { error?: string } | null)?.error ?? 'That was not saved. Try again.')); await read() }
  return { b, note, read, send, setNote }
}
const Wait = ({ bad, again }: { bad: boolean; again: () => void }) => (bad ? <div className="ap-ls"><button type="button" className="ap-r" onClick={again}><span><span><b>Aria’s notes could not be read</b><small>Tap to try again</small></span></span></button></div> : <p className="ap-mu" role="status">Reading Aria’s notes</p>)
const when = (t: string) => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return (today ? '' : d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ') + d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) }

export function AriaBook({ businessId }: { businessId: string }) {
  const { b, note, read, send } = useBook(businessId), [open, setOpen] = useState<string | null>(null)
  if (!b || b === 'bad') return <Wait bad={b === 'bad'} again={() => void read()} />
  const earned = b.trust.filter(t => t.n >= ENOUGH)
  return <>
    <h2>How much she asks</h2>
    <div className="ap-ls" role="radiogroup" aria-label="How much Aria asks">{LEVELS_OF_ROPE.map(r => <button type="button" role="radio" aria-checked={b.rope === r} key={r} className="ap-r" onClick={() => void send({ op: 'rope', rope: r })}><span><span><b>{ROPE_WORDS[r].title}</b><small>{ROPE_WORDS[r].sub}</small></span>{b.rope === r && <Check className="as-tick" size={20} strokeWidth={2.6} aria-hidden="true" />}</span></button>)}</div>
    <p className="ap-mu">Whatever you choose, paying, orders, passwords, deleting and anything that reaches customers always waits for you.</p>
    <h2>What she no longer asks about</h2>
    {earned.length ? <div className="ap-ls">{earned.map(t => <button type="button" role="switch" aria-checked={t.always} key={t.key} className="ap-r" onClick={() => void send({ op: 'always', key: t.key, on: !t.always })}><span><span><b>{t.label}</b><small>{'You said yes ' + t.n + ' times in a row'}</small></span><i className="as-tg" aria-hidden="true" /></span></button>)}</div> : <p className="ap-mu">Nothing yet. After you say yes to the same button {ENOUGH} times in a row, she offers to stop asking. One no and she asks again.</p>}
    <h2>What you showed her</h2>
    {b.lessons.length ? <div className="ap-ls">{b.lessons.map(l => <div key={l.id}><button type="button" className="ap-r" aria-expanded={open === l.id} onClick={() => { buzz(); setOpen(o => (o === l.id ? null : l.id)) }}><span><span><b>{l.name}</b><small>{l.steps.length === 1 ? 'One step' : l.steps.length + ' steps'}</small></span></span></button>
      {open === l.id && <div className="as-steps"><ol>{l.steps.map((x, i) => <li key={i}>{inWords(x).replace(/^./, c => c.toUpperCase())}</li>)}</ol><button type="button" className="as-b" onClick={() => void send({ op: 'forget', id: l.id })}>Forget this job</button></div>}</div>)}</div>
      : <p className="ap-mu">Say “let me show you”, do the job once on one of Aria’s pages, and press Done. After that, say its name and she does it.</p>}
    {note && <p className="ap-mu" role="status">{note}</p>}
  </>
}

const HOW: Record<string, string> = { done: 'Done', stopped: 'Stopped', stuck: 'Got stuck', lost: 'Lost the connection' }
export function AriaDid({ businessId }: { businessId: string }) {
  const { b, note, read, setNote } = useBook(businessId), [open, setOpen] = useState<string | null>(null), [at, setAt] = useState(-1), [busy, setBusy] = useState<string | null>(null), t = useRef(0)
  useEffect(() => () => window.clearInterval(t.current), [])
  if (!b || b === 'bad') return <Wait bad={b === 'bad'} again={() => void read()} />
  const play = (n: number) => { buzz(); window.clearInterval(t.current); setAt(0); let k = 0; t.current = window.setInterval(() => { k++; if (k >= n) { window.clearInterval(t.current); window.setTimeout(() => setAt(-1), 900) } else setAt(k) }, 700) }
  const undo = async (id: string) => { buzz(); setBusy(id); const r = await saveFetch('/api/aria/ask/rollback', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ log_id: id }) }).catch(() => null), j = await r?.json().catch(() => null) as { ok?: boolean; error?: string } | null; setBusy(null); setNote(j?.ok ? 'Undone. It is back as it was.' : j?.error ?? 'Not undone: the connection dropped. Try again.'); await read() }
  return <>
    {b.undo === null ? <p className="ap-mu">What can be undone could not be read.</p> : b.undo.length > 0 && <><h2>Can still be undone</h2><div className="ap-ls">{b.undo.map(u => <div key={u.id} className="ap-r as-f"><span><span><b>{u.what}</b><small>{when(u.at)}</small></span><button type="button" className="as-b" disabled={busy === u.id} onClick={() => void undo(u.id)}><Undo2 size={16} aria-hidden="true" /> Undo</button></span></div>)}</div><p className="ap-mu">Every change made on a screen in the last hour, by you, your team or Aria. What was sent or paid is never here.</p></>}
    {note && <p className="ap-mu" role="status">{note}</p>}
    <h2>Jobs she did in front of you</h2>
    {b.did === null ? <p className="ap-mu">The list could not be read.</p> : !b.did.length ? <p className="ap-mu">Nothing yet. Ask her for something and it is written down here, step by step.</p> : <div className="ap-ls">{b.did.map(d => <div key={d.id}>
      <button type="button" className="ap-r" aria-expanded={open === d.id} onClick={() => { buzz(); window.clearInterval(t.current); setAt(-1); setOpen(o => (o === d.id ? null : d.id)) }}><i className={'ap-st ' + (d.how === 'done' ? 'ok' : 'bad')}>{d.how === 'done' ? <Check size={18} strokeWidth={2.6} aria-hidden="true" /> : <X size={18} strokeWidth={2.6} aria-hidden="true" />}</i><span><span><b>{d.goal}</b><small>{(HOW[d.how] ?? '') + (d.where === 'web' ? ', on a website' : '') + '. ' + when(d.at)}</small></span></span></button>
      {open === d.id && <div className="as-steps" data-play={at >= 0 || undefined}><p>{d.say}</p>{d.steps.length > 0 && <><ol>{d.steps.map((x, i) => <li key={i} data-on={at === i || undefined} data-past={at > i || undefined}>{at === i && <i className="as-her" aria-hidden="true"><AriaFace size={30} /></i>}{didWords(x)}</li>)}</ol><button type="button" className="as-b" onClick={() => play(d.steps.length)}><Play size={16} aria-hidden="true" /> Play it back</button></>}</div>}
    </div>)}</div>}
  </>
}
