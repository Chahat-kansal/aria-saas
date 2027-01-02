'use client'
/**
 * ARIA-PHONE-7 — DO IT FOR ME. Say it once; what the phone can do is done, what reaches somebody is written and waits for his thumb,
 * what is about the shop is answered by the same Ask Aria as everywhere, and what is on a website is an errand he can watch and stop.
 * The newest is at the top, under the box, so the keyboard never covers it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlarmClock, ArrowUp, CalendarPlus, Camera, Check, ExternalLink, Globe, ListChecks, Mail, MapPin, MessageCircle, MessageSquare, Mic, Music, Phone, Search, Settings, SlidersHorizontal, Smartphone, Sparkles, Square, Timer, X } from 'lucide-react'
import AnswerMarkdown from '@/components/ask-aria-ax/AnswerMarkdown'
import StagedActionCard from '@/components/aria/StagedActionCard'
import { proposalFrom, type ActionProposal } from '@/lib/aria/action-approval'
import { saveFetch } from '@/lib/api/save-fetch'
import type { ErrandView } from '@/lib/errands/runner'
import { together, describe as words, goAhead, parse, searchLink, STARTERS, type Plan, type Step } from '@/lib/owner-phone/do-it'
import { buzz } from '@/lib/owner-phone/motion'
import { canListen, listen, run, type Hands, type Ran } from '@/lib/owner-phone/phone-tools'
import { Orb } from './cards'

interface Doing { step: Step; state: 'idle' | 'busy' | 'ok' | 'bad'; ran?: Ran; answer?: { text: string; conversation: string | null; proposal: ActionProposal | null }; errand?: string; need?: string }
interface Turn { id: number; text: string; say: string; question: string | null; thinking: boolean; failed?: boolean; items: Doing[] }
export interface Errands { connected: boolean; allowed: boolean; errands: ErrandView[] }
const I = { size: 18, strokeWidth: 2.2, 'aria-hidden': true } as const
const ICON: Record<Step['do'], JSX.Element> = { open: <Smartphone {...I} />, call: <Phone {...I} />, text: <MessageSquare {...I} />, email: <Mail {...I} />, alarm: <AlarmClock {...I} />, timer: <Timer {...I} />, event: <CalendarPlus {...I} />, navigate: <MapPin {...I} />, web: <Search {...I} />, play: <Music {...I} />, setting: <Settings {...I} />, switch: <SlidersHorizontal {...I} />, level: <SlidersHorizontal {...I} />, camera: <Camera {...I} />, ask: <MessageCircle {...I} />, job: <ListChecks {...I} />, show: <Sparkles {...I} />, teach: <Sparkles {...I} />, routine: <Sparkles {...I} />, missed: <ListChecks {...I} />, ring: <Phone {...I} />, rule: <Check {...I} />, browse: <Globe {...I} />, errand: <Globe {...I} /> }
/** What was said stays while the phone is open, so closing the panel to look at something does not lose it. Memory only, one shop at a time. */
let kept: { who: string; turns: Turn[]; talk: string | null } | null = null
let next = 1

export function DoItForMe({ businessId, hands, mic, errands, reload, allow, openJobs, close }: { businessId: string; hands: Hands; /** Opened by the microphone: listen at once. */ mic: boolean; errands: Errands | null; reload: () => void; allow: () => Promise<boolean>; openJobs: (el: HTMLElement) => void; close: () => void }) {
  const [turns, setTurns] = useState<Turn[]>(() => (kept?.who === businessId ? kept.turns.map(t => ({ ...t, thinking: false, failed: t.failed || t.thinking })) : []))
  const [text, setText] = useState(''), [hearing, setHearing] = useState(false), [src, setSrc] = useState<string | null>(null)
  const talk = useRef<string | null>(kept?.who === businessId ? kept.talk : null), ear = useRef<{ stop: () => void } | null>(null), h = useRef(hands), all = useRef(turns), box = useRef<HTMLInputElement>(null), live = useRef(true)
  h.current = hands
  const put = useCallback((f: (t: Turn[]) => Turn[]) => { all.current = f(all.current).slice(0, 20); kept = { who: businessId, turns: all.current, talk: talk.current }; if (live.current) setTurns(all.current) }, [businessId])
  const edit = useCallback((id: number, k: number, p: Partial<Doing>) => put(l => l.map(t => (t.id === id ? { ...t, items: t.items.map((d, i) => (i === k ? { ...d, ...p } : d)) } : t))), [put])

  const carry = useCallback(async (id: number, k: number, step: Step) => {
    edit(id, k, { state: 'busy', ran: undefined, need: undefined })
    const post = async (url: string, body: object) => { const r = await saveFetch(url, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ...body }) }); return { ok: r.ok, j: await r.json().catch(() => ({})) as Record<string, unknown> } }
    try {
      if (step.do === 'ask') {
        const r = await post('/api/owner/ask', { message: step.question, conversation_id: talk.current })
        if (!r.ok) { edit(id, k, { state: 'bad', ran: { ok: false, said: String(r.j.error ?? 'Aria could not answer just then.') } }); return }
        if (typeof r.j.conversation_id === 'string') talk.current = r.j.conversation_id
        edit(id, k, { state: 'ok', answer: { text: String(r.j.response || 'That is not in your records.'), conversation: talk.current, proposal: proposalFrom(r.j.action) } })
      } else if (together(step) && (step.do !== 'errand' || h.current.site)) {
        h.current.perform(step); edit(id, k, { state: 'ok', ran: { ok: true, said: 'On it, in front of you' } })
      } else if (step.do === 'job') {
        const r = await post('/api/owner/jobs', { ask: step.ask })
        edit(id, k, r.ok ? { state: 'ok', ran: { ok: true, said: 'Aria is on it. You can close the phone' } } : { state: 'bad', ran: { ok: false, said: String(r.j.error ?? 'It did not start.') } })
      } else if (step.do === 'errand') {
        const r = await post('/api/owner/errands', { errand: step })
        edit(id, k, r.ok ? { state: 'ok', errand: String(r.j.id) } : { state: 'bad', need: typeof r.j.need === 'string' ? r.j.need : undefined, ran: { ok: false, said: String(r.j.error ?? 'It did not start.') } })
        if (r.ok) reload()
      } else {
        const r = await run(step, h.current)
        edit(id, k, { state: r.ok ? 'ok' : r.pick ? 'idle' : 'bad', ran: r })
        if (r.ok) buzz(10)
      }
    } catch { edit(id, k, { state: 'bad', ran: { ok: false, said: 'No connection just then. Nothing was done.' } }) }
  }, [businessId, edit, reload])

  const say = useCallback(async (said: string) => {
    const t = said.trim(); if (!t) return
    setText(''); box.current?.blur()
    const id = next++, open = all.current[0], carryOn = !!open?.question && !open.items.length
    const before = carryOn ? all.current.slice(0, 3).reverse().flatMap(x => [{ who: 'owner' as const, text: x.text.slice(0, 1200) }, ...(x.question || x.say ? [{ who: 'aria' as const, text: (x.question ?? x.say).slice(0, 1200) }] : [])]) : undefined
    put(l => [{ id, text: t, say: '', question: null, thinking: true, items: [] }, ...l])
    let plan: Plan | null = carryOn ? null : parse(t)
    if (!plan) try {
      const r = await saveFetch('/api/owner/phone-assistant', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, text: t, before }) })
      plan = r.ok ? ((await r.json()) as { plan?: Plan }).plan ?? null : null
    } catch { /* said below */ }
    if (!plan) { put(l => l.map(x => (x.id === id ? { ...x, thinking: false, failed: true } : x))); return }
    const p = plan
    put(l => l.map(x => (x.id === id ? { ...x, thinking: false, say: p.say, question: p.question, items: p.steps.map(step => ({ step, state: 'idle' as const })) } : x)))
    for (const k of goAhead(p.steps)) await carry(id, k, p.steps[k])
  }, [businessId, carry, put])

  const hear = useCallback(() => {
    if (h.current.talk) { h.current.talk(); return }
    if (ear.current) { ear.current.stop(); return }
    buzz(12); setHearing(true); setText('')
    const e = listen(h.current.system, setText); ear.current = e
    void e.text.then(t => { ear.current = null; if (!live.current) return; setHearing(false); if (t) void say(t); else setText('') })
  }, [say])
  const first = useRef(mic)
  useEffect(() => { live.current = true; if (first.current) { first.current = false; if (canListen(h.current.system)) hear(); else box.current?.focus() } return () => { live.current = false; ear.current?.stop() } }, [hear])

  const view = (id: string | undefined) => errands?.errands.find(e => e.id === id)
  const stop = async (id: string) => { buzz(); await saveFetch('/api/owner/errands', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, stop: id }) }).catch(() => undefined); reload() }
  const link = (e: ErrandView | Extract<Step, { do: 'errand' }>) => ('do' in e ? searchLink(e) : { url: e.link, site: 'the search' })
  const errandCard = (e: ErrandView) => <div key={e.id} className="as-er" data-status={e.status}>
    <div className="as-erh"><b>{e.title}</b>{e.status === 'running' || e.status === 'stopping' ? <button type="button" className="as-b" disabled={e.status === 'stopping'} onClick={() => void stop(e.id)}>{e.status === 'stopping' ? 'Stopping' : 'Stop'}</button> : null}</div>
    {(e.status === 'running' || e.status === 'stopping') ? <><p className="as-now" role="status"><span className="ap-spin" />{e.steps.at(-1)}{e.site ? <small>{e.site}</small> : null}</p></> : <p className="as-say">{e.say}</p>}
    {e.options.length > 0 && <ul className="as-op">{e.options.map((o, i) => <li key={i}><span><b>{o.title}</b>{o.detail && <small>{o.detail}</small>}</span>{o.price && <em>{o.price}</em>}{o.url && <a href={o.url} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + o.title}><ExternalLink size={18} aria-hidden="true" /></a>}</li>)}</ul>}
    {(e.status === 'ready' || e.status === 'needs_you') && e.live && <a className="as-b main wide" href={e.live} target="_blank" rel="noopener noreferrer">{e.status === 'ready' ? 'Check it and finish' : 'Take over from here'}</a>}
    {['failed', 'needs_you', 'stopped'].includes(e.status) && !e.live && e.link && <a className="as-b wide" href={e.link} target="_blank" rel="noopener noreferrer">Do it myself</a>}
  </div>
  const item = (t: Turn, d: Doing, k: number) => {
    const w = words(d.step), e = view(d.errand), go = () => void carry(t.id, k, d.step)
    if (d.errand) return e ? errandCard(e) : <div key={k} className="as-er"><p className="as-now"><span className="ap-spin" />Starting</p></div>
    if (d.answer) return <div key={k} className="as-an"><AnswerMarkdown text={d.answer.text} idPrefix={'do' + t.id + '-' + k} openSrc={src} onToggleSrc={setSrc} />{d.answer.proposal && <StagedActionCard proposal={d.answer.proposal} conversationId={d.answer.conversation} active={t === turns.find(x => x.items.some(y => y.answer?.proposal))} sendTurn={m => void askMore(m)} prefill={setText} />}</div>
    const er = d.step.do === 'errand' && !hands.site ? d.step : null, off = er && errands && (!errands.connected || !errands.allowed)
    return <div key={k} className="as-it" data-state={d.state}>
      <i className="ap-st">{d.state === 'busy' ? <span className="ap-spin" /> : d.state === 'ok' ? <Check {...I} /> : d.state === 'bad' ? <X {...I} /> : ICON[d.step.do]}</i>
      <span><b>{w.title}</b>{(d.ran?.said || w.sub) && <small role={d.ran ? 'status' : undefined}>{d.ran?.said ?? w.sub}</small>}</span>
      {d.state !== 'busy' && !(off && er) && !(d.state === 'ok' && (d.step.do === 'alarm' || d.step.do === 'timer' || d.step.do === 'job')) && !d.ran?.old && !d.ran?.pick && d.step.do !== 'ask' && <button type="button" className="as-b" onClick={go} aria-label={(d.state === 'idle' ? w.button : 'Again') + ', ' + w.title}>{d.state === 'idle' ? w.button : 'Again'}</button>}
      {d.step.do === 'job' && d.state === 'ok' && <button type="button" className="as-b" onClick={ev => openJobs(ev.currentTarget)}>See jobs</button>}
      {d.state === 'bad' && d.step.do === 'ask' && <button type="button" className="as-b" onClick={go}>Try again</button>}
      {off && er && <div className="as-off"><p>{errands.connected ? 'Aria may use websites for you once you allow it. She never pays, signs in or types a card.' : 'Aria has no web browser connected yet, so she opens the search with your details filled in.'}</p>
        {errands.connected && <button type="button" className="as-b main" onClick={() => void allow().then(ok => { if (ok) go() })}>Allow and start</button>}<a className={'as-b' + (errands.connected ? '' : ' main')} href={link(er).url} target="_blank" rel="noopener noreferrer">Open {link(er).site}</a></div>}
      {d.ran?.pick && <div className="as-pick">{d.ran.pick.map(p => <button type="button" key={p.name + p.number} onClick={() => void carry(t.id, k, { ...d.step, to: p.number } as Step)}><b>{p.name}</b><small>{p.number}</small></button>)}</div>}
    </div>
  }
  /** An answer to a card Aria put up, in the same conversation. */
  const askMore = async (m: string) => { const id = next++; put(l => [{ id, text: m === 'confirm' ? 'Yes, go ahead' : m === '[ARIA_SAVE_PLAN]' ? 'Save it as a plan' : m, say: '', question: null, thinking: false, items: [{ step: { do: 'ask', question: m }, state: 'idle' }] }, ...l]); await carry(id, 0, { do: 'ask', question: m }) }
  const shown = new Set(turns.flatMap(t => t.items.map(d => d.errand)).filter(Boolean)), other = (errands?.errands ?? []).filter(e => !shown.has(e.id))

  return <>
    <header className="ap-sh"><h1>Do it for me</h1><button type="button" className="ap-x" aria-label="Close" onClick={close}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></header>
    <form className="as-in" data-hearing={hearing || undefined} onSubmit={e => { e.preventDefault(); void say(text) }}>
      <Orb /><input ref={box} value={text} onChange={e => setText(e.target.value)} placeholder={hearing ? 'Listening' : 'What needs doing?'} aria-label="What needs doing?" autoComplete="off" enterKeyHint="go" maxLength={1200} />
      {text.trim() && !hearing ? <button type="submit" aria-label="Do it"><ArrowUp size={20} strokeWidth={2.6} aria-hidden="true" /></button> : canListen(hands.system) ? <button type="button" aria-label={hearing ? 'Stop listening' : 'Say it'} aria-pressed={hearing} onClick={hear}>{hearing ? <Square size={16} fill="currentColor" aria-hidden="true" /> : <Mic size={20} strokeWidth={2.2} aria-hidden="true" />}</button> : null}
    </form>
    {turns.map(t => <section key={t.id} className="as-tn">
      <p className="as-me">{t.text}</p>
      {t.thinking && <p className="as-now" role="status"><span className="ap-spin" />Working it out</p>}
      {t.failed && <p className="as-say">That did not get through. Nothing was done. <button type="button" className="go" onClick={() => void say(t.text)}>Try again</button></p>}
      {(t.question || (t.say && !(t.items.length === 1 && t.items[0].ran) && !t.items.every(d => d.ran?.ok === false))) && <p className="as-say">{t.question ?? t.say}</p>}
      {t.items.map((d, k) => item(t, d, k))}
    </section>)}
    {!turns.length && <><h2>Try one</h2><div className="ap-ls as-st">{STARTERS.map(s => <button type="button" key={s.label} className="ap-r" onClick={() => void say(s.say)}><span><b>{s.label}</b></span></button>)}</div></>}
    {other.length > 0 && <><h2>Errands</h2>{other.slice(0, 5).map(errandCard)}</>}
    <p className="ap-mu">You press send, call and pay. Aria gets everything ready up to there.</p>
  </>
}
