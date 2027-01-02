'use client'
/**
 * ARIA-PHONE-8 — TALK TO HER AND SHE DOES IT, IN FRONT OF YOU.
 * One strip at the bottom of the phone. He says it; she says what she will do, goes to the button, presses it, walks through the pages and
 * tells him how it went, then listens again. Tapping her, or the strip, interrupts. Nothing here decides what she may press: lib/owner-phone/pilot does.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronLeft, RotateCw, ExternalLink, Keyboard, Mic, Square, X } from 'lucide-react'
import AnswerMarkdown from '@/components/ask-aria-ax/AnswerMarkdown'
import StagedActionCard from '@/components/aria/StagedActionCard'
import { proposalFrom, type ActionProposal } from '@/lib/aria/action-approval'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Option } from '@/lib/errands/guard'
import { ENOUGH, trustKey, type Rope, type Trusted } from '@/lib/owner-phone/trust'
import { asGoal, fromLesson, hasDetails, inWords, keep, lessonIn, pathOf, readName, type Lesson, type Shown } from '@/lib/owner-phone/teach'
import { watchHim } from '@/lib/owner-phone/teach-record'
import { addressFor, describe as words, goAhead, isAddress, opens, parse, reaches, searchLink, type Plan, type Step } from '@/lib/owner-phone/do-it'
import { buzz } from '@/lib/owner-phone/motion'
import { native } from '@/lib/owner-phone/native'
import type { Link, PilotMove, Where } from '@/lib/owner-phone/pilot'
import { pilot, type Reply, type Think } from '@/lib/owner-phone/pilot-run'
import { number, run, type Hands } from '@/lib/owner-phone/phone-tools'
import { ariaSurface, siteSurface, type Spot } from '@/lib/owner-phone/surface'
import { canHear, hear, hush, speak } from '@/lib/owner-phone/voice'
import { canApproveByVoice, needsTapToApprove, parseSpokenDecision, readBackScript } from '@/lib/voice/hands-busy'
import { AriaPuppet, type Mood, type Puppet } from './Puppet'

type Mode = 'hear' | 'think' | 'talk' | 'work' | 'ask' | 'his' | 'idle' | 'watch'
interface Card { text?: string; proposal?: ActionProposal | null; options?: Option[]; link?: { url: string; site: string }; pick?: { name: string; number: string }[]; list?: string[] }
export interface LiveProps {
  businessId: string; hands: Hands; /** This Android app speaks and listens by itself. */ voice: boolean; pages: Link[]; first: Step | null; slug: string
  frame: () => HTMLIFrameElement | null; openPage: (href: string) => void; /** The app's icon on the home screen, when it is in sight. */ icon: (name: string) => HTMLElement | null
  type: () => void; close: () => void
}
const LISTEN = ['stop', 'cancel', 'thats all', 'that is all', 'nothing', 'no thanks', 'goodbye', 'bye', 'im done', 'thank you', 'thanks']
const plain = (t: string) => t.toLowerCase().replace(/[’']/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()

interface Notes { rope: Rope; trust: Trusted[]; lessons: Lesson[]; calls: boolean }
/** A job that was broken off, for "carry on". */
interface Left { s: Extract<Step, { do: 'show' | 'errand' }>; did: string[]; lesson: Lesson | null }
const CARRY = /^(?:okay |ok |yes )?(?:carry on|continue|keep going|go on|resume|finish it|pick up where you left off)\b[, ]*(?:but |and |with )?(.*)$/i

export function Live(p: LiveProps) {
  const now = useRef(p); now.current = p
  const [mode, setMode] = useState<Mode>('idle'), [line, setLine] = useState(''), [heard, setHeard] = useState(''), [card, setCard] = useState<Card | null>(null), [site, setSite] = useState<string | null>(null), [mute, setMute] = useState(false), [src, setSrc] = useState<string | null>(null)
  const pup = useRef<Puppet>(null), bar = useRef<HTMLDivElement>(null), getBar = useCallback(() => bar.current, [])
  const live = useRef(true), job = useRef(0), ear = useRef<{ stop: () => void } | null>(null), reply = useRef<((r: Reply) => void) | null>(null), talk = useRef<string | null>(null), said = useRef<{ who: 'owner' | 'aria'; text: string }[]>([]), silent = useRef(0), talking = useRef(false), deafNow = useRef(false)
  const notes = useRef<Notes | null>(null), left = useRef<Left | null>(null), shownNow = useRef<Shown[]>([]), stopWatching = useRef<(() => void) | null>(null), doneShowing = useRef<((keep: boolean) => void) | null>(null), [count, setCount] = useState(0)
  const at = useRef<{ url: string; title: string } | null>(null), [address, setAddress] = useState<string | null>(null), [typed, setTyped] = useState<string | null>(null)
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

  /* ── her notebook: how much to ask, what has earned trust, what he showed her ── */
  const book = useCallback(async (): Promise<Notes | null> => {
    if (notes.current) return notes.current
    const r = await saveFetch('/api/owner/helper?business_id=' + encodeURIComponent(now.current.businessId), { inline: true }).catch(() => null), j = r?.ok ? await r.json().catch(() => null) as Notes | null : null
    return (notes.current = j)
  }, [])
  const note = useCallback(async <T,>(body: object): Promise<T | null> => { const r = await saveFetch('/api/owner/helper', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: now.current.businessId, ...body }) }).catch(() => null); return r?.ok ? await r.json().catch(() => null) as T | null : null }, [])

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
  const perform = useCallback(async (s: Extract<Step, { do: 'show' | 'errand' }>, me: number, more: { before?: string[]; lesson?: Lesson | null; change?: string } = {}) => {
    const web = s.do === 'errand', link = web ? searchLink(s) : null
    setCard(null); mood('work', 'think')
    const here = web && !!at.current && (s.here === true || !!more.before)
    if (web) { document.documentElement.classList.add('as-web'); if (!here) setSite(link!.site); await new Promise(r => setTimeout(r, 120)) }
    else if (!now.current.frame()) { now.current.openPage('/dashboard'); await new Promise(r => setTimeout(r, 700)) }
    let site0 = '', nth = more.before?.length ?? 0, earned: { key: string; words: string } | null = null
    const b = await book(), lesson = more.lesson ?? null, asked: Promise<unknown>[] = []
    const goal = web ? s.ask + ' ' + (here ? '(On the page that is open now, unless it clearly needs another.)' : JSON.stringify({ from: s.from, to: s.to, date: s.date, back: s.back, people: s.people, place: s.place })) : s.goal
    try {
      const r = await pilot({
        goal, where: web ? 'web' : 'aria', start: here ? undefined : link?.url, surface: web ? siteSurface(hole) : ariaSurface({ frame: now.current.frame, go: now.current.openPage }), think: lesson && !more.change ? fromLesson(lesson, think('aria')) : think(web ? 'web' : 'aria'), shown: !!lesson, before: more.before,
        // when her notes cannot be read she asks about everything that could matter, as on the first day
        rope: b?.rope ?? 'usual', trusted: (u, w) => { const k = trustKey(u, w); return !!k && !!notes.current?.trust.some(t => t.key === k && t.always) },
        said: (u, w, yes) => { asked.push(note<{ key: string | null; n: number; always: boolean }>({ op: 'said', at: u.slice(0, 600), words: w.slice(0, 200), yes }).then(r => { if (r?.key && yes && !r.always && (r.n === ENOUGH || r.n === ENOUGH * 3)) earned = { key: r.key, words: w }; if (r?.key) notes.current = null })) }, on: () => live.current && me === job.current,
        body: { to: async at => { await pup.current?.to(at) }, hit: () => pup.current?.hit(), note: (w, h) => { setCount(++nth); setLine(w); pup.current?.say(w, 2600); setMode('work'); if (web && h && h !== site0) { site0 = h; setSite(h) } } },
        talk: { ask: t => wait(t, 'ask'), his: t => wait(t, 'his'), tell: t => wait(t, web ? 'his' : 'ask', true) /* a question about the job, or a sign-in he does on the website himself */ },
      })
      left.current = r.how === 'done' ? null : { s, did: r.did, lesson }
      void note({ op: 'did', goal: (lesson?.name ?? (web ? s.title || s.ask : s.goal)).slice(0, 300), where: web ? 'web' : 'aria', how: r.how, say: r.say.slice(0, 1200), steps: r.did.slice(-40).map(d => d.slice(0, 700)) })
      setCount(0)
      if (!live.current || me !== job.current) return
      await pup.current?.home()
      if (r.options.length) setCard({ options: r.options })
      await tell(r.say, 'talk', r.how === 'done' ? 'glad' : 'sorry')
      await Promise.all(asked); const e = earned as { key: string; words: string } | null
      if (e && live.current && me === job.current) { // the offer comes after the job, never in the middle of it
        const a = await wait('That’s a few times now you’ve said yes to “' + e.words.slice(0, 40) + '”. Shall I stop asking about that one?', 'ask')
        if (a === 'yes') { const ok = await note({ op: 'always', key: e.key, on: true }); notes.current = null; await tell(ok ? 'Okay. Say no to it once, or switch it off in Settings, and I’ll ask again.' : 'That wasn’t saved, so I’ll keep asking.') } else if (a === 'no') await tell('I’ll keep asking.')
      }
    } catch (e) { console.error('[aria-live]', e); await pup.current?.home(); await tell('That didn’t work. Nothing else was changed.', 'talk', 'sorry') }
  }, [book, hole, note, tell, think, wait])
  const shutSite = useCallback(() => { document.documentElement.classList.remove('as-web'); setSite(null); at.current = null; void native('siteClose') }, [])
  /** His browser: the page, and her waiting beside it. */
  const browse = useCallback(async (a: string) => {
    const url = addressFor(a); document.documentElement.classList.add('as-web'); setSite(new URL(url).hostname.replace(/^www\./, '')); setCard(null); setLine(''); await new Promise(r => setTimeout(r, 140))
    const ok = await native<boolean>('siteOpen', { url, ...hole() }, 35_000)
    if (ok !== true) await tell('That address can’t be opened here.', 'talk', 'sorry')
  }, [hole, tell])

  /* ── show her once ── */
  const teach = useCallback(async (given: string, me: number) => {
    shownNow.current = []; setCount(0); setCard(null)
    await tell('Show me. Open the page and do it as you always do. Press Done when that’s all.', 'watch', 'hear'); if (!live.current || me !== job.current) return
    setMode('watch'); setLine('Show me. I’m watching')
    const ok = await new Promise<boolean>(r => {
      doneShowing.current = r
      stopWatching.current = watchHim(now.current.frame, x => { shownNow.current = keep(shownNow.current, x); setCount(shownNow.current.length); const w = inWords(x); setLine(w.charAt(0).toUpperCase() + w.slice(1)); pup.current?.say(x.do === 'his' ? 'That one stays yours' : 'Got it', 1100) })
    })
    stopWatching.current?.(); stopWatching.current = null; doneShowing.current = null
    if (!live.current || me !== job.current) return
    const steps = shownNow.current; setCount(0)
    if (!ok) { await tell('Okay, I kept nothing.'); return }
    if (!steps.length) { await tell('I didn’t see you press anything on one of Aria’s pages, so there is nothing to keep.', 'talk', 'sorry'); return }
    let name = readName(given)
    if (!name) { await tell('Got it, ' + (steps.length === 1 ? 'one step' : steps.length + ' steps') + '. What shall I call it?', 'ask', 'ask'); setMode('hear'); name = readName(await listenOnce() ?? ''); setHeard('') }
    if (!live.current || me !== job.current) return
    if (!name) name = readName((pathOf(steps[0].at).split('/').at(-1) || 'My job').replace(/-/g, ' ') + ' job')
    const r = await note<{ lesson?: Lesson }>({ op: 'teach', name, steps }); notes.current = null
    await tell(r ? 'I’ve got it. Say “' + name + '” and I’ll do it for you.' : 'That wasn’t saved. Show me again in a moment.', 'talk', r ? 'glad' : 'sorry')
  }, [listenOnce, note, tell])
  const routine = useCallback(async (l: Lesson, change: string, me: number) => {
    let c = change
    if (!c && hasDetails(l)) { const a = await wait('The same details as last time?', 'ask'); if (a === 'no') { await tell('What’s different?', 'ask', 'ask'); setMode('hear'); c = await listenOnce() ?? ''; if (!c) { await tell('I didn’t hear what’s different, so I’ve left it.'); return } } else if (a !== 'yes') c = a.said }
    if (!live.current || me !== job.current) return
    await perform({ do: 'show', goal: asGoal(l, c) }, me, { lesson: l, change: c })
  }, [listenOnce, perform, tell, wait])
  const missed = useCallback(async () => {
    mood('think', 'think'); setLine('Looking at the last day')
    const r = await saveFetch('/api/owner/helper?missed=1&business_id=' + encodeURIComponent(now.current.businessId), { inline: true }).catch(() => null), j = r?.ok ? await r.json().catch(() => null) as { say: string; waiting: { title: string }[] | null } | null : null
    if (!j) { await tell('I couldn’t read the last day just then.', 'talk', 'sorry'); return }
    if (j.waiting?.length) setCard({ list: j.waiting.slice(0, 6).map(w => w.title) })
    await tell(j.say)
  }, [tell])
  const post = useCallback(async (url: string, body: object) => { const r = await saveFetch(url, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null); return { ok: !!r?.ok, j: await r?.json().catch(() => null) as Record<string, unknown> | null } }, [])
  const rule = useCallback(async (sentence: string) => {
    const r = await post('/api/owner/rules', { op: 'preview', sentence })
    if (r.ok && r.j?.rule) { const a = await wait('From now on: “' + sentence + '”. Shall I save that as a rule?', 'ask'); if (a !== 'yes') { await tell('Okay, not saved.'); return } const s = await post('/api/owner/rules', { op: 'rule', sentence }); await tell(s.ok ? 'Saved. I’ll keep to it.' : 'That wasn’t saved. Try again in a moment.', 'talk', s.ok ? 'glad' : 'sorry'); return }
    if (r.ok && r.j?.grant) { now.current.openPage('/owner/' + now.current.slug + '/autopilot'); await tell('That would let me approve in your place, so it needs your PIN. I’ve opened the page for it.'); return }
    await tell('I can’t turn that into a rule yet. I can keep ones like “always ask me before reorders over 300 dollars”.', 'talk', 'sorry')
  }, [post, tell, wait])
  const ring = useCallback(async (s: Extract<Step, { do: 'ring' }>) => {
    const b = await book(), h = now.current.hands
    if (!b?.calls) { const r = await run({ do: 'call', to: s.to }, h); if (r.pick) setCard({ pick: r.pick }); await tell(r.ok ? 'I can’t ring people myself until a phone line is connected to Aria, so I’ve got the number ready for you to call.' : 'I can’t ring people myself until a phone line is connected to Aria.', 'talk', r.ok ? 'talk' : 'sorry'); return }
    let to = s.to; const n = await number(s.to, h)
    if ('number' in n) { if (!n.number) { await tell('I need their number for that. Say it again with the number.', 'talk', 'sorry'); return } to = n.number }
    else if (n.pick) { setCard({ pick: n.pick }); const a = await wait('Which one? ' + n.pick.map(x => x.name).join(', or ') + '.', 'ask'); setCard(null); const hit = n.pick.find(x => typeof a === 'object' && (x.number === a.said || plain(x.name) === plain(a.said))); if (!hit) { await tell('I didn’t catch which one, so I haven’t rung anybody.'); return } to = hit.number }
    else { await tell(n.said, 'talk', 'sorry'); return }
    const a = await wait('I’ll say I’m your automated assistant, and then: “' + s.script + '” Shall I put that call up for your approval?', 'ask')
    if (a !== 'yes') { await tell(a === 'no' ? 'Okay, no call.' : 'Tell me again what I should say, and I’ll read it back.'); return }
    const r = await post('/api/voice/calls', { to, script: s.script, purpose: s.purpose || 'Phone call', talk: true })
    await tell(r.ok ? 'It’s waiting in Decisions. Approve it there, press Place call, and I’ll ring.' : String(r.j?.error ?? 'That call could not be prepared.') , 'talk', r.ok ? 'glad' : 'sorry')
  }, [book, post, tell, wait])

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
    if (s.do === 'browse') { if (h.site) { await browse(s.address); return } const u = addressFor(s.address); setCard({ link: { url: u, site: isAddress(s.address) ? s.address : 'Google' } }); await tell('My own browser is in the Android app. Here is the page.'); return }
    if (s.do === 'teach') { await teach(s.name, me); return }
    if (s.do === 'routine') { const l = (await book())?.lessons.find(x => plain(x.name) === plain(s.name)); if (l) await routine(l, s.change, me); else await tell('I don’t know a job called ' + s.name + '. Say “let me show you”, and I’ll learn it.', 'talk', 'sorry'); return }
    if (s.do === 'missed') { await missed(); return }
    if (s.do === 'rule') { await rule(s.sentence); return }
    if (s.do === 'ring') { await ring(s); return }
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
  }, [answer, book, browse, missed, perform, ring, routine, rule, teach, tell, wait])

  const handle = useCallback(async (t: string) => {
    const me = ++job.current; said.current = [...said.current, { who: 'owner' as const, text: t.slice(0, 1200) }].slice(-7); setHeard(t); setCard(null); mood('think', 'think'); setLine('')
    const on = t.trim().match(CARRY), was = left.current
    if (on && was) { const c = on[1].trim(); await tell(c ? 'Okay. Carrying on with that.' : 'Carrying on.'); await perform(was.s, me, { before: [...was.did, c ? 'The owner says: ' + c : 'The owner says: carry on from here'], lesson: was.lesson, change: 'carry on from what is done' + (c ? '. ' + c : '') }); return }
    const mine = lessonIn(t, (await book())?.lessons ?? []); if (!live.current || me !== job.current) return
    if (mine) { await routine(mine.lesson, mine.change, me); return }
    let plan: Plan | null = said.current.length > 1 && said.current.at(-2)?.text.endsWith('?') ? null : parse(t)
    if (!plan) try { const r = await saveFetch('/api/owner/phone-assistant', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: now.current.businessId, text: t, before: said.current.slice(0, -1).slice(-6), ...(now.current.hands.site ? { site: true } : {}), ...(at.current ? { open: { title: at.current.title.slice(0, 300), url: at.current.url.slice(0, 3000) } } : {}) }) }); plan = r.ok ? ((await r.json()) as { plan?: Plan }).plan ?? null : null } catch { /* said below */ }
    if (!live.current || me !== job.current) return
    if (!plan) { await tell('I couldn’t get through just then. Say it again?', 'talk', 'sorry'); return }
    if (plan.question) { await tell(plan.question, 'talk', 'ask'); return }
    const steps = plan.steps, auto = new Set(goAhead(steps))
    if (plan.say && !(steps.length === 1 && (auto.has(0) && steps[0].do !== 'ask' || steps[0].do === 'ask'))) await tell(plan.say)
    for (const [k, s] of steps.entries()) { if (!live.current || me !== job.current) return; if (opens(s) && k < steps.length - 1 && s.do !== 'open') continue; await step(s, me, steps.length === 1) }
  }, [book, perform, routine, step, tell])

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
  const interrupt = useCallback(() => { buzz(12); job.current++; round.current++; hush(); ear.current?.stop(); reply.current?.('no'); doneShowing.current?.(false); window.setTimeout(() => { if (live.current) void pup.current?.home().then(() => converse()) }, 140) }, [converse])
  /** Stops whatever she was doing, without starting to listen: he is going somewhere himself. */
  const interruptOnly = () => { job.current++; round.current++; hush(); ear.current?.stop(); reply.current?.('no'); doneShowing.current?.(false); mood('idle', 'rest') }
  const tapStrip = () => { if (mode === 'hear') { ear.current?.stop(); return } if (mode === 'watch') return; if (mode === 'talk' && !reply.current) { hush(); return } interrupt() }

  useEffect(() => {
    live.current = true; const s = now.current.first
    const t = window.setTimeout(() => { if (s) { const me = ++job.current; void tell(s.do === 'show' ? 'Watch me.' : s.do === 'errand' ? 'Let me look.' : '').then(() => step(s, me, true)).then(() => { if (!live.current || me !== job.current) return; if (s.do === 'browse' && at.current) mood('idle', 'rest'); else void converse() }) } else if (!canHear(now.current.hands.system)) now.current.type(); else void converse() }, 350)
    return () => { live.current = false; window.clearTimeout(t); job.current++; round.current++; hush(); ear.current?.stop(); reply.current?.('no'); stopWatching.current?.(); doneShowing.current?.(false); document.documentElement.classList.remove('as-web'); void native('siteClose'); document.querySelectorAll<HTMLIFrameElement>('.ap-win iframe').forEach(f => { try { delete f.contentDocument!.documentElement.dataset.ariaLive } catch { /* gone */ } }) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, when it opens

  /* ── the website view says where it is, and keeps to the room there is: the keyboard and her strip both change it ── */
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ url: string; title: string; busy?: boolean }>).detail; if (!d?.url) return; at.current = { url: d.url, title: d.title ?? '' }; try { setSite(new URL(d.url).hostname.replace(/^www\./, '')) } catch { /* between pages */ } }
    window.addEventListener('aria-site', on); return () => window.removeEventListener('aria-site', on)
  }, [])
  useEffect(() => {
    if (site === null || !bar.current) return
    let t = 0; const place = () => { window.clearTimeout(t); t = window.setTimeout(() => { void native('sitePlace', hole()) }, 180) }, o = new ResizeObserver(place); o.observe(bar.current); window.addEventListener('resize', place); place()
    return () => { o.disconnect(); window.clearTimeout(t); window.removeEventListener('resize', place) }
  }, [site === null, hole]) // eslint-disable-line react-hooks/exhaustive-deps -- while a website is open

  const top = mode === 'hear' ? (heard || 'I’m listening') : line || (mode === 'think' ? 'Thinking' : mode === 'idle' ? 'Tap me and say what you need' : '')
  return <div className="as-live" data-mode={mode} data-site={site !== null || undefined} role="region" aria-label="Talking with Aria">
    {site !== null && <form className="as-site" onSubmit={e => { e.preventDefault(); const a = (address ?? '').trim(); (document.activeElement as HTMLElement | null)?.blur(); setAddress(null); if (a) { interruptOnly(); void browse(a) } }}>
      <button type="button" aria-label="Back one page" onClick={() => void native('siteBack')}><ChevronLeft size={22} aria-hidden="true" /></button>
      <input value={address ?? site} onFocus={e => { setAddress(at.current?.url ?? site); const t = e.currentTarget; window.setTimeout(() => t.select(), 30) }} onBlur={() => setAddress(null)} onChange={e => setAddress(e.target.value)} aria-label="Address or search" inputMode="url" enterKeyHint="go" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} />
      <button type="button" aria-label="Load the page again" onClick={() => void native('siteReload')}><RotateCw size={19} aria-hidden="true" /></button>
      <button type="button" aria-label="Close the website" onClick={() => { const quiet = mode === 'idle'; interrupt(); shutSite(); if (quiet || now.current.first?.do === 'browse') now.current.close() }}><X size={20} aria-hidden="true" /></button></form>}
    <AriaPuppet ref={pup} bar={getBar} poke={interrupt} />
    <div ref={bar} className="as-strip">
      {card && <div className="as-card">
        {card.text && <div className="as-an"><AnswerMarkdown text={card.text} idPrefix="live" openSrc={src} onToggleSrc={setSrc} /></div>}
        {card.proposal && <StagedActionCard proposal={card.proposal} conversationId={talk.current} active disabled={mode === 'think'} sendTurn={m => { reply.current?.({ said: m }); if (!reply.current) void answer(m) }} prefill={() => now.current.type()} />}
        {card.options && <ul className="as-op">{card.options.map((o, i) => <li key={i}><span><b>{o.title}</b>{o.detail && <small>{o.detail}</small>}</span>{o.price && <em>{o.price}</em>}{o.url && <a href={o.url} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + o.title}><ExternalLink size={18} aria-hidden="true" /></a>}</li>)}</ul>}
        {card.list && <ul className="as-op">{card.list.map((x, i) => <li key={i}><span><b>{x}</b></span></li>)}</ul>}
        {card.link && <a className="as-b main wide" href={card.link.url} target="_blank" rel="noopener noreferrer">Open {card.link.site}</a>}
        {card.pick && <div className="as-pick">{card.pick.map(x => <button type="button" key={x.name + x.number} onClick={() => reply.current?.({ said: x.number })}><b>{x.name}</b><small>{x.number}</small></button>)}</div>}
      </div>}
      {site !== null && mode === 'idle' && typed === null && <button type="button" className="as-key" aria-label="Type to Aria" onClick={() => setTyped('')}><Keyboard size={21} aria-hidden="true" /></button>}
      <button type="button" className="as-line" onClick={tapStrip} aria-live="polite"><span>{mode === 'hear' && heard ? heard : top}</span>{mute && mode !== 'hear' && <small>Your phone has no voice for me, so read along</small>}{(mode === 'work' || mode === 'watch') && count > 0 && <small>{mode === 'watch' ? count + (count === 1 ? ' step so far' : ' steps so far') : 'Step ' + count}</small>}</button>
      {mode === 'watch' && <div className="as-yn"><button type="button" className="as-b main" onClick={() => doneShowing.current?.(true)}>Done</button><button type="button" className="as-b" onClick={() => doneShowing.current?.(false)}>Forget it</button></div>}
      {(mode === 'ask' || mode === 'his') && !card?.pick && <div className="as-yn">{mode === 'ask' ? <><button type="button" className="as-b main" onClick={() => reply.current?.('yes')}>Yes</button><button type="button" className="as-b" onClick={() => reply.current?.('no')}>No</button></> : <><button type="button" className="as-b main" onClick={() => reply.current?.('yes')}>I’ve done it</button><button type="button" className="as-b" onClick={() => reply.current?.('no')}>Leave it</button></>}</div>}
      {typed !== null && site !== null && <form className="as-type" onSubmit={e => { e.preventDefault(); const t = typed.trim(); setTyped(null); if (!t) return; (document.activeElement as HTMLElement | null)?.blur(); interruptOnly(); void handle(t).then(() => { if (live.current) mood('idle', 'rest') }) }}>
        <input autoFocus value={typed} onChange={e => setTyped(e.target.value)} placeholder="What shall I do on this page?" aria-label="Tell Aria what to do on this page" enterKeyHint="go" autoComplete="off" />
        <button type="submit" aria-label="Send">{typed.trim() ? <ArrowUp size={20} aria-hidden="true" /> : <X size={20} aria-hidden="true" />}</button></form>}
      <div className="as-ctl">
        <button type="button" aria-label="Type instead" onClick={() => { if (site === null) { now.current.type(); return } interruptOnly(); setTyped('') /* the page stays where it is */ }}><Keyboard size={22} aria-hidden="true" /></button>
        <button type="button" className="big" aria-label={mode === 'hear' ? 'Finish speaking' : mode === 'idle' ? 'Talk' : 'Stop and listen'} onClick={tapStrip}>{mode === 'hear' ? <i className="as-wave" aria-hidden="true"><b /><b /><b /><b /></i> : mode === 'idle' ? <Mic size={26} aria-hidden="true" /> : <Square size={18} fill="currentColor" aria-hidden="true" />}</button>
        <button type="button" aria-label="End" onClick={() => now.current.close()}><X size={22} aria-hidden="true" /></button>
      </div>
    </div>
  </div>
}
