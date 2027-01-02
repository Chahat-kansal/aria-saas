'use client'
/**
 * ARIA-PHONE-8 — TALK TO HER AND SHE DOES IT, IN FRONT OF YOU.
 * One strip at the bottom of the phone. He says it; she says what she will do, goes to the button, presses it, walks through the pages and
 * tells him how it went, then listens again. Tapping her, or the strip, interrupts. Nothing here decides what she may press: lib/owner-phone/pilot does.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, Keyboard, Mic, Square, X } from 'lucide-react'
import AnswerMarkdown from '@/components/ask-aria-ax/AnswerMarkdown'
import StagedActionCard from '@/components/aria/StagedActionCard'
import { proposalFrom, type ActionProposal } from '@/lib/aria/action-approval'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Option } from '@/lib/errands/guard'
import { describe as words, goAhead, opens, parse, reaches, searchLink, type Plan, type Step } from '@/lib/owner-phone/do-it'
import { buzz } from '@/lib/owner-phone/motion'
import { native } from '@/lib/owner-phone/native'
import type { Link, PilotMove, Where } from '@/lib/owner-phone/pilot'
import { pilot, type Reply, type Think } from '@/lib/owner-phone/pilot-run'
import { run, type Hands } from '@/lib/owner-phone/phone-tools'
import { ariaSurface, siteSurface, type Spot } from '@/lib/owner-phone/surface'
import { canHear, hear, hush, speak } from '@/lib/owner-phone/voice'
import { canApproveByVoice, needsTapToApprove, parseSpokenDecision, readBackScript } from '@/lib/voice/hands-busy'
import { AriaPuppet, type Mood, type Puppet } from './Puppet'

type Mode = 'hear' | 'think' | 'talk' | 'work' | 'ask' | 'his' | 'idle'
interface Card { text?: string; proposal?: ActionProposal | null; options?: Option[]; link?: { url: string; site: string }; pick?: { name: string; number: string }[] }
export interface LiveProps {
  businessId: string; hands: Hands; /** This Android app speaks and listens by itself. */ voice: boolean; pages: Link[]; first: Step | null
  frame: () => HTMLIFrameElement | null; openPage: (href: string) => void; /** The app's icon on the home screen, when it is in sight. */ icon: (name: string) => HTMLElement | null
  type: () => void; close: () => void
}
const LISTEN = ['stop', 'cancel', 'thats all', 'that is all', 'nothing', 'no thanks', 'goodbye', 'bye', 'im done', 'thank you', 'thanks']
const plain = (t: string) => t.toLowerCase().replace(/[’']/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()

export function Live(p: LiveProps) {
  const now = useRef(p); now.current = p
  const [mode, setMode] = useState<Mode>('idle'), [line, setLine] = useState(''), [heard, setHeard] = useState(''), [card, setCard] = useState<Card | null>(null), [site, setSite] = useState<string | null>(null), [mute, setMute] = useState(false), [src, setSrc] = useState<string | null>(null)
  const pup = useRef<Puppet>(null), bar = useRef<HTMLDivElement>(null), getBar = useCallback(() => bar.current, [])
  const live = useRef(true), job = useRef(0), ear = useRef<{ stop: () => void } | null>(null), reply = useRef<((r: Reply) => void) | null>(null), talk = useRef<string | null>(null), said = useRef<{ who: 'owner' | 'aria'; text: string }[]>([]), silent = useRef(0), talking = useRef(false), deafNow = useRef(false)
  const mood = (m: Mode, f: Mood) => { if (!live.current) return; setMode(m); pup.current?.mood(f) }
  const hole = useCallback((): Spot => { const b = bar.current?.getBoundingClientRect(), t = document.querySelector('.as-site')?.getBoundingClientRect(); return { l: 0, t: Math.round(t?.bottom ?? 60), w: window.innerWidth, h: Math.max(200, Math.round((b?.top ?? window.innerHeight) - (t?.bottom ?? 60))) } }, [])

  /** Says it, and shows it: a phone on silent must still make sense. */
  const tell = useCallback(async (t: string, m: Mode = 'talk', f: Mood = 'talk') => {
    if (!t || !live.current) return
    said.current = [...said.current, { who: 'aria' as const, text: t.slice(0, 1200) }].slice(-7)
    setLine(t); mood(m, f); talking.current = true
    const ok = await speak(t, now.current.voice); talking.current = false
    if (!live.current) return
    if (!ok) { setMute(true); await new Promise(r => setTimeout(r, Math.min(4200, 900 + t.length * 38))) }
  }, [])
  const listenOnce = useCallback(async (): Promise<string | null> => {
    if (!live.current || !canHear(now.current.hands.system)) { deafNow.current = true; return null }
    setHeard(''); const e = hear(now.current.voice, now.current.hands.system, t => { if (live.current) setHeard(t) }); ear.current = e
    const t = await e.text; if (ear.current === e) ear.current = null
    return t
  }, [])

  /* ── a question she asks in the middle of a job: answered aloud, or with a thumb ── */
  const wait = useCallback(async (t: string, m: 'ask' | 'his', yesCounts = m === 'ask'): Promise<Reply> => {
    const me = job.current; let got: (r: Reply) => void = () => undefined
    const tapped = new Promise<Reply>(r => { got = r; reply.current = x => { hush(); ear.current?.stop(); r(x) } })
    const aloud = (async () => {
      await tell(t, m, 'ask')
      for (let k = 0; k < (m === 'his' ? 40 : 4); k++) {
        if (reply.current === null || me !== job.current || !live.current) return
        setMode(m); const h = await listenOnce(); if (reply.current === null || me !== job.current) return
        if (!h) { if (deafNow.current) return; if (m === 'his') await new Promise(r => setTimeout(r, 1500)); continue }
        const d = parseSpokenDecision(h), w = plain(h)
        if (m === 'his' && /^(done|ive done it|its done|carry on|continue|go on|finished|i did it|okay done)$/.test(w)) { got('yes'); return }
        if (d === 'no' || LISTEN.includes(w)) { got('no'); return }
        // "yes" to something only he may press is not a press
        if (d === 'yes') { if (yesCounts) { got('yes'); return } await tell('That one’s yours to press. Tell me when it’s done.', m, 'ask'); continue }
        said.current = [...said.current, { who: 'owner' as const, text: h }].slice(-7); got({ said: h }); return
      }
    })()
    void aloud
    const r = await tapped; reply.current = null; if (live.current) { setHeard(''); setMode('work') }
    return r
  }, [listenOnce, tell])

  const think = useCallback((where: Where): Think => async l => {
    const b = now.current
    for (let k = 0; k < 2; k++) try {
      const r = await saveFetch('/api/owner/pilot', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: b.businessId, goal: l.goal, where, page: { ...l.page, url: l.page.url.slice(0, 2900), items: l.page.items.map(i => ({ ...i, href: i.href.slice(0, 600), form: i.form.slice(0, 600) })) }, did: l.did.map(d => d.slice(0, 600)), left: l.left, now: new Date().toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }), pages: where === 'aria' ? b.pages.slice(0, 200) : undefined }) })
      if (r.ok) return await r.json() as { move: PilotMove | null; note: string }
      if (r.status === 429) return null
    } catch { /* once more */ }
    return null
  }, [])

  /** The job itself. */
  const perform = useCallback(async (s: Extract<Step, { do: 'show' | 'errand' }>, me: number) => {
    const web = s.do === 'errand', link = web ? searchLink(s) : null
    setCard(null); mood('work', 'think')
    if (web) { document.documentElement.classList.add('as-web'); setSite(link!.site); await new Promise(r => setTimeout(r, 120)) }
    else if (!now.current.frame()) { now.current.openPage('/dashboard'); await new Promise(r => setTimeout(r, 700)) }
    let site0 = ''
    const goal = web ? s.ask + ' ' + JSON.stringify({ from: s.from, to: s.to, date: s.date, back: s.back, people: s.people, place: s.place }) : s.goal
    try {
      const r = await pilot({
        goal, where: web ? 'web' : 'aria', start: link?.url, surface: web ? siteSurface(hole) : ariaSurface({ frame: now.current.frame, go: now.current.openPage }), think: think(web ? 'web' : 'aria'), on: () => live.current && me === job.current,
        body: { to: async at => { await pup.current?.to(at) }, hit: () => pup.current?.hit(), note: (w, h) => { setLine(w); pup.current?.say(w, 2600); setMode('work'); if (web && h && h !== site0) { site0 = h; setSite(h) } } },
        talk: { ask: t => wait(t, 'ask'), his: t => wait(t, 'his'), tell: t => wait(t, web ? 'his' : 'ask', true) /* a question about the job, or a sign-in he does on the website himself */ },
      })
      if (!live.current || me !== job.current) return
      await pup.current?.home()
      if (r.options.length) setCard({ options: r.options })
      await tell(r.say, 'talk', r.how === 'done' ? 'glad' : 'sorry')
    } catch (e) { console.error('[aria-live]', e); await pup.current?.home(); await tell('That didn’t work. Nothing else was changed.', 'talk', 'sorry') }
  }, [hole, tell, think, wait])
  const shutSite = useCallback(() => { document.documentElement.classList.remove('as-web'); setSite(null); void native('siteClose') }, [])

  const answer = useCallback(async (q: string) => {
    mood('think', 'think'); setLine('Looking in your records')
    const r = await saveFetch('/api/owner/ask', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: now.current.businessId, message: q, conversation_id: talk.current }) }).catch(() => null)
    const j = r?.ok ? await r.json().catch(() => null) as Record<string, unknown> | null : null
    if (!j) { await tell('I couldn’t get to your records just then.', 'talk', 'sorry'); return }
    if (typeof j.conversation_id === 'string') talk.current = j.conversation_id
    const t = String(j.response || 'That isn’t in your records.'), pr = proposalFrom(j.action)
    setCard({ text: t, proposal: pr })
    if (pr && canApproveByVoice(pr, 'pending', false) && !needsTapToApprove(pr)) { const a = await wait(readBackScript(pr), 'ask'); if (a === 'yes') await answer('confirm'); else if (a === 'no') await tell('Okay, I’ve left it.'); else await answer(a.said); return }
    await tell(pr ? readBackScript(pr) : t)
  }, [tell, wait])

  const step = useCallback(async (s: Step, me: number, alone: boolean) => {
    const h = now.current.hands
    if (s.do === 'ask') { await answer(s.question); return }
    if (s.do === 'show') { await perform(s, me); return }
    if (s.do === 'errand') { if (h.site) { await perform(s, me); return } const l = searchLink(s); setCard({ link: l }); await tell('I can do this in front of you in the Android app. Here is the search, filled in, on ' + l.site + '.'); return }
    if (s.do === 'job') { const r = await saveFetch('/api/owner/jobs', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: now.current.businessId, ask: s.ask }) }).catch(() => null); await tell(r?.ok ? 'I’m on it. I’ll keep working with the phone away.' : 'That didn’t start. Try me again.', 'talk', r?.ok ? 'glad' : 'sorry'); return }
    // the icon itself is pressed when it can be seen
    if (s.do === 'open') { const i = now.current.icon(s.app); if (i) { const r = i.getBoundingClientRect(); await pup.current?.to({ l: r.left, t: r.top, w: r.width, h: r.height }); pup.current?.hit(); await new Promise(x => setTimeout(x, 160)) } }
    // what reaches somebody is asked about when it is one of several, and always ends with his own thumb in the other app
    if (reaches(s) && !alone) { const a = await wait(words(s).title + (s.do === 'text' ? ': ' + s.message : '') + '. Shall I open it, ready to send?', 'ask'); if (a !== 'yes') { await tell('Okay, I’ve left that one.'); return } }
    let r = await run(s, h)
    if (r.pick) {
      setCard({ pick: r.pick }); const a = await wait('Which one? ' + r.pick.map(x => x.name).join(', or ') + '.', 'ask'), w = typeof a === 'object' ? plain(a.said) : '', hit = r.pick.find(x => x.number === (typeof a === 'object' ? a.said : '')) ?? r.pick.find(x => w && (plain(x.name) === w || plain(x.name).split(' ').some(y => w.split(' ').includes(y) && r.pick!.filter(z => plain(z.name).split(' ').includes(y)).length === 1)))
      setCard(null); if (!hit) { await tell('I didn’t catch which one, so I’ve left it.', 'talk', 'sorry'); return } r = await run({ ...s, to: hit.number } as Step, h)
    }
    buzz(8); await pup.current?.home(); await tell(r.said.replace(/[.]*$/, '') + '.', 'talk', r.ok ? 'glad' : 'sorry')
  }, [answer, perform, tell, wait])

  const handle = useCallback(async (t: string) => {
    const me = ++job.current; said.current = [...said.current, { who: 'owner' as const, text: t.slice(0, 1200) }].slice(-7); setHeard(t); setCard(null); mood('think', 'think'); setLine('')
    let plan: Plan | null = said.current.length > 1 && said.current.at(-2)?.text.endsWith('?') ? null : parse(t)
    if (!plan) try { const r = await saveFetch('/api/owner/phone-assistant', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: now.current.businessId, text: t, before: said.current.slice(0, -1).slice(-6), ...(now.current.hands.site ? { site: true } : {}) }) }); plan = r.ok ? ((await r.json()) as { plan?: Plan }).plan ?? null : null } catch { /* said below */ }
    if (!live.current || me !== job.current) return
    if (!plan) { await tell('I couldn’t get through just then. Say it again?', 'talk', 'sorry'); return }
    if (plan.question) { await tell(plan.question, 'talk', 'ask'); return }
    const steps = plan.steps, auto = new Set(goAhead(steps))
    if (plan.say && !(steps.length === 1 && (auto.has(0) && steps[0].do !== 'ask' || steps[0].do === 'ask'))) await tell(plan.say)
    for (const [k, s] of steps.entries()) { if (!live.current || me !== job.current) return; if (opens(s) && k < steps.length - 1 && s.do !== 'open') continue; await step(s, me, steps.length === 1) }
  }, [step, tell])

  /* ── the conversation: she does it, then listens again. Twice nothing, and she waits to be tapped ── */
  const round = useRef(0)
  const converse = useCallback(async () => {
    const me = ++round.current; silent.current = 0
    while (live.current && me === round.current) {
      mood('hear', 'hear'); setLine('')
      const t = await listenOnce(); if (!live.current || me !== round.current) return
      if (!t) { if (deafNow.current || ++silent.current >= 2) { mood('idle', 'rest'); return } continue }
      silent.current = 0
      if (LISTEN.includes(plain(t))) { await tell('Okay. Tap me when you need me.'); if (live.current) now.current.close(); return }
      await handle(t); if (!live.current || me !== round.current) return
      setHeard('')
    }
  }, [handle, listenOnce, tell])
  const interrupt = useCallback(() => { buzz(12); job.current++; round.current++; hush(); ear.current?.stop(); reply.current?.('no'); window.setTimeout(() => { if (live.current) void pup.current?.home().then(() => converse()) }, 140) }, [converse])
  const tapStrip = () => { if (mode === 'hear') { ear.current?.stop(); return } if (mode === 'talk' && !reply.current) { hush(); return } interrupt() }

  useEffect(() => {
    live.current = true; const s = now.current.first
    const t = window.setTimeout(() => { if (s && (s.do === 'show' || s.do === 'errand')) { const me = ++job.current; void tell(s.do === 'show' ? 'Watch me.' : 'Let me look.').then(() => step(s, me, true)).then(() => { if (live.current && me === job.current) void converse() }) } else if (!canHear(now.current.hands.system)) now.current.type(); else void converse() }, 350)
    return () => { live.current = false; window.clearTimeout(t); job.current++; round.current++; hush(); ear.current?.stop(); reply.current?.('no'); document.documentElement.classList.remove('as-web'); void native('siteClose'); document.querySelectorAll<HTMLIFrameElement>('.ap-win iframe').forEach(f => { try { delete f.contentDocument!.documentElement.dataset.ariaLive } catch { /* gone */ } }) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, when it opens

  const top = mode === 'hear' ? (heard || 'I’m listening') : line || (mode === 'think' ? 'Thinking' : mode === 'idle' ? 'Tap me and say what you need' : '')
  return <div className="as-live" data-mode={mode} role="region" aria-label="Talking with Aria">
    {site !== null && <div className="as-site"><span><b>{site}</b><small>The real website, on this phone. You can touch it too</small></span><button type="button" aria-label="Close the website" onClick={() => { interrupt(); shutSite() }}><X size={20} aria-hidden="true" /></button></div>}
    <AriaPuppet ref={pup} bar={getBar} poke={interrupt} />
    <div ref={bar} className="as-strip">
      {card && <div className="as-card">
        {card.text && <div className="as-an"><AnswerMarkdown text={card.text} idPrefix="live" openSrc={src} onToggleSrc={setSrc} /></div>}
        {card.proposal && <StagedActionCard proposal={card.proposal} conversationId={talk.current} active disabled={mode === 'think'} sendTurn={m => { reply.current?.({ said: m }); if (!reply.current) void answer(m) }} prefill={() => now.current.type()} />}
        {card.options && <ul className="as-op">{card.options.map((o, i) => <li key={i}><span><b>{o.title}</b>{o.detail && <small>{o.detail}</small>}</span>{o.price && <em>{o.price}</em>}{o.url && <a href={o.url} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + o.title}><ExternalLink size={18} aria-hidden="true" /></a>}</li>)}</ul>}
        {card.link && <a className="as-b main wide" href={card.link.url} target="_blank" rel="noopener noreferrer">Open {card.link.site}</a>}
        {card.pick && <div className="as-pick">{card.pick.map(x => <button type="button" key={x.name + x.number} onClick={() => reply.current?.({ said: x.number })}><b>{x.name}</b><small>{x.number}</small></button>)}</div>}
      </div>}
      <button type="button" className="as-line" onClick={tapStrip} aria-live="polite"><span>{mode === 'hear' && heard ? heard : top}</span>{mute && mode !== 'hear' && <small>Your phone has no voice for me, so read along</small>}</button>
      {(mode === 'ask' || mode === 'his') && !card?.pick && <div className="as-yn">{mode === 'ask' ? <><button type="button" className="as-b main" onClick={() => reply.current?.('yes')}>Yes</button><button type="button" className="as-b" onClick={() => reply.current?.('no')}>No</button></> : <><button type="button" className="as-b main" onClick={() => reply.current?.('yes')}>I’ve done it</button><button type="button" className="as-b" onClick={() => reply.current?.('no')}>Leave it</button></>}</div>}
      <div className="as-ctl">
        <button type="button" aria-label="Type instead" onClick={() => now.current.type()}><Keyboard size={22} aria-hidden="true" /></button>
        <button type="button" className="big" aria-label={mode === 'hear' ? 'Finish speaking' : mode === 'idle' ? 'Talk' : 'Stop and listen'} onClick={tapStrip}>{mode === 'hear' ? <i className="as-wave" aria-hidden="true"><b /><b /><b /><b /></i> : mode === 'idle' ? <Mic size={26} aria-hidden="true" /> : <Square size={18} fill="currentColor" aria-hidden="true" />}</button>
        <button type="button" aria-label="End" onClick={() => now.current.close()}><X size={22} aria-hidden="true" /></button>
      </div>
    </div>
  </div>
}
