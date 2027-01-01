'use client'
import './aria-live.css'
import './assistant.css'
import AriaFace from './AriaFace'
import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import type { Aria } from '@/lib/aria-live/character'
import { companionOn, COMPANION_EVENT, COMPANION_KEY, inShort, jobNews, lookAgainMs, openWish, setCompanion, stepOf } from '@/lib/aria-live/desk'
import { proposalFrom, type ActionProposal } from '@/lib/aria/action-approval'
import { saveFetch } from '@/lib/api/save-fetch'
import type { ChatAction } from '@/lib/owner-app/chat'
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import type { OwnerJob } from '@/lib/owner-app/jobs'
import { useReader } from '@/lib/query/use-read'

const DayBox = dynamic(() => import('./DayBox'), { ssr: false }), AnswerMarkdown = dynamic(() => import('@/components/ask-aria-ax/AnswerMarkdown'), { ssr: false }), StagedActionCard = dynamic(() => import('@/components/aria/StagedActionCard'), { ssr: false })
interface Turn { role: 'user' | 'assistant'; content: string; actions?: ChatAction[]; proposal?: ActionProposal | null; failed?: boolean }
interface Jobs { running: OwnerJob[]; done_today: OwnerJob[]; standing: OwnerJob[] }
export interface AssistantProps {
  businessId: string
  where: 'dashboard' | 'canopy'
  /** Open a page of Aria. In Canopy it gets its own window. */
  onOpen: (route: string, name: string) => void
  /** Canopy: find an app by what the owner called it. `at` is where she jumps before it opens. */
  findApp?: (name: string) => { name: string; at: HTMLElement | null; run: () => void } | null
  /** What else she can stand on. */
  ledges?: () => HTMLElement[]
  open?: boolean
  /** The owner asked for less movement: her picture stands there instead of the live one. */
  quiet?: boolean
  /** Something she must not stand over is in front (the Till). The button still opens her. */
  away?: boolean
  onOpenChange?: (open: boolean) => void
}

/** With nothing on, a lantern after dark; by day her paws are free. */
const rest = () => { const h = new Date().getHours(); return h >= 19 || h < 5 ? 'lantern' as const : null }

/**
 * ARIA-LIVE-1 — Aria on the screen, as an assistant. She answers (the same grounded brain as Ask Aria), takes work away and does it while
 * the owner carries on (the same background jobs as the phone app), comes back when it is finished or when she needs a yes, and opens things.
 * She never approves, sends or spends by herself: a decision is the owner's tap, and one that needs a PIN opens the page that asks for it.
 */
export default function Assistant({ businessId, where, onOpen, findApp, ledges, open: asked, onOpenChange, quiet = false, away = false }: AssistantProps) {
  const [own, setOwn] = useState(false), open = asked ?? own, [here, setHere] = useState(false), [drawn, setDrawn] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([]), [q, setQ] = useState(''), [thinking, setThinking] = useState(false), [conversation, setConversation] = useState<string | null>(null)
  const [wait, setWait] = useState<OwnerDecision[] | null>(null), [skip, setSkip] = useState(0), [jobs, setJobs] = useState<Jobs | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [unread, setUnread] = useState(false), [source, setSource] = useState<string | null>(null)
  const stage = useRef<HTMLDivElement>(null), ground = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null), box = useRef<HTMLInputElement>(null), end = useRef<HTMLDivElement>(null), aria = useRef<Aria | null>(null), read = useReader()
  /** What opens first is the day itself: her three jobs, memory and switches. Asking is one tab over. */
  const [tab, setTab] = useState<'day' | 'ask'>('day'), day = open && tab === 'day'
  const setOpen = useCallback((v: boolean) => { setOwn(v); onOpenChange?.(v) }, [onOpenChange])
  const now = useRef({ open, setOpen, ledges, wait }); now.current = { open, setOpen, ledges, wait }

  // ── Is she here? Not inside a Canopy window (that page is already on her desk), and not when the owner sent her off. ──
  useEffect(() => {
    if (window.self !== window.top) return
    const look = () => { let v: string | null = null; try { v = localStorage.getItem(COMPANION_KEY) } catch { /* private window: she is here */ } setHere(!away && companionOn(v)) }
    const told = (e: Event) => setHere(!away && (e as CustomEvent<boolean>).detail)
    look(); window.addEventListener(COMPANION_EVENT, told)
    return () => window.removeEventListener(COMPANION_EVENT, told)
  }, [away])

  // ── Drawing her waits until the page itself is done ──
  useEffect(() => {
    if (!here || quiet || day) return // in the day she is already there, bigger
    let off = false, a: Aria | null = null, seen = 0
    const begin = () => void import('@/lib/aria-live/character').then(c => {
      if (off || !stage.current || !c.can3D()) return
      const g = ground.current!
      a = aria.current = c.createAria({ stage: stage.current, window: { w: 380, h: 380 }, calm: true, stay: where === 'dashboard', size: () => (now.current.open ? 40 : 34) * (window.innerWidth < 720 ? .8 : 1), home: () => (now.current.open && panel.current ? panel.current : g),
        ledges: () => [g, ...(now.current.open && panel.current ? [panel.current] : []), ...(now.current.ledges?.() ?? [])], usable: (_, r, s) => r.t > 96 && r.t <= s.H + 2, start: { x: window.innerWidth - 190, y: -120 },
        onPoke: () => { if (now.current.open) return false; now.current.setOpen(true); return true }, onLost: () => { a?.destroy(); if (aria.current === a) aria.current = null; setDrawn(false) } })
      const made = a; seen = window.setInterval(() => { if (made.ready) { clearInterval(seen); setDrawn(true) } }, 80); a.hold(rest()); a.pose({ aL: 2.5, aR: 2.5, mouth: 1 }, 'wow'); const it = a
      it.act(async () => { await it.wait(1400); it.pose({ aR: 2.4, mouth: 1 }, 'happy'); await it.wait(900); it.pose({}, 'open') })
    }).catch(() => { /* she stays off the screen; everything still works from the button */ })
    const idle = window.requestIdleCallback ? window.requestIdleCallback(begin, { timeout: 4000 }) : window.setTimeout(begin, 1800)
    return () => { off = true; clearInterval(seen); if (window.cancelIdleCallback) window.cancelIdleCallback(idle); else clearTimeout(idle); a?.destroy(); if (aria.current === a) aria.current = null; setDrawn(false) }
  }, [here, where, quiet, day])
  const play = useCallback((f: (a: Aria) => Promise<void>) => { const a = aria.current; if (a) a.act(() => f(a)) }, [])
  /** Walk up, hands high, one line. */
  const announce = useCallback((line: string, kind: 'coin' | 'heart' | null, ms = 5200) => play(async a => { a.pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'happy'); if (kind) a.burst(kind, a.A.x, a.A.y - 80, 5); const h = now.current.open && panel.current ? panel.current : ground.current!; a.say(line, ms); await a.jump(h, h === ground.current ? .82 : .86, { flip: true }); a.hold(kind ? 'parcel' : 'clipboard'); a.pose({}, kind ? 'happy' : 'keen'); await a.wait(5200); a.hold(rest()); a.pose({}, 'open') }), [play])

  // ── What is going on: on opening, on coming back, often while a job runs, rarely otherwise ──
  const check = useCallback(async (fresh = false) => {
    const [j, d] = await Promise.allSettled([read<Jobs>(`/api/owner/jobs?business_id=${businessId}`, { fresh, quiet: true }), read<{ decisions?: OwnerDecision[] }>(`/api/owner/decisions?business_id=${businessId}&status=waiting`, { fresh, quiet: true })])
    setUnread(j.status === 'rejected' || d.status === 'rejected')
    if (d.status === 'fulfilled') { const l = d.value.decisions ?? [], before = now.current.wait; setWait(l); if (before && !now.current.open) { const n = l.find(x => !before.some(b => b.id === x.id)); if (n) announce(`I need a yes or no: ${n.title ?? 'something came up'}`, null, 7000) } }
    if (j.status === 'fulfilled') {
      setJobs(j.value); const key = 'aria_jobs_seen:' + businessId; let seen: string[] | null = null
      try { seen = JSON.parse(localStorage.getItem(key) ?? 'null') as string[] | null } catch { /* she may say it twice */ }
      const n = jobNews([...j.value.running, ...j.value.done_today], Array.isArray(seen) ? seen : null)
      try { localStorage.setItem(key, JSON.stringify(n.seen)) } catch { /* private window */ }
      if (n.asks[0]) announce(`I’m stuck without you: ${n.asks[0].title}`, null, 7000); else if (n.stuck[0]) announce(`That one didn’t work: ${n.stuck[0].title}`, null, 7000); else if (n.finished[0]) announce(n.finished.length > 1 ? `${n.finished.length} jobs are done.` : `Done: ${n.finished[0].title}`, 'coin', 7000)
    }
  }, [businessId, read, announce])
  const running = jobs?.running.length ?? 0, active = here || open
  useEffect(() => {
    if (!active) return
    const first = window.setTimeout(() => void check(), open ? 0 : 6000), every = window.setInterval(() => { if (!document.hidden) void check(true) }, lookAgainMs(running)), back = () => { if (!document.hidden) void check() }
    document.addEventListener('visibilitychange', back)
    return () => { clearTimeout(first); clearInterval(every); document.removeEventListener('visibilitychange', back) }
  }, [active, open, running, check])

  useEffect(() => { if (!open || day) return; setSaid(''); setSkip(0); box.current?.focus({ preventScroll: true }); play(async a => { a.pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'happy'); await a.jump(panel.current ?? ground.current!, .86, { flip: true }); a.pose({}, 'open') }) }, [open, day, play])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [turns, thinking])

  // ── Asking ──
  async function ask(text: string) {
    const t = text.trim(); if (!t || thinking) return
    setQ(''); setSaid('')
    const wish = findApp ? openWish(t) : null, app = wish ? findApp!(wish) : null
    if (app) { const go = () => { app.run() }; if (aria.current && app.at) { const at = app.at, late = window.setTimeout(go, 1100); play(async a => { a.pose({ aL: 2.6, aR: 2.6, mouth: 1 }, 'wow'); a.say(`${app.name}, coming up.`, 1800); await a.jump(at, .5, { flip: true, h: 120 }); clearTimeout(late); go(); a.pose({}, 'open') }) } else go(); setOpen(false); return }
    const before = turns.filter(x => !x.failed).map(x => ({ role: x.role, content: x.content }))
    setTurns(l => [...l, { role: 'user', content: t }]); setThinking(true)
    play(async a => { a.hold('lens'); a.pose({ lean: .08 }, 'keen'); a.say('Let me look.', 2200); for (;;) { await a.walk(.7); await a.wait(700); await a.walk(.9); await a.wait(700) } })
    const r = await saveFetch('/api/owner/ask', { inline: true, alone: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, message: t, messages: before, conversation_id: conversation }) })
    const j = await r.json().catch(() => null) as { response?: string; conversation_id?: string | null; action?: unknown; actions?: ChatAction[] } | null
    setThinking(false)
    if (!r.ok || !j) { setTurns(l => [...l, { role: 'assistant', content: 'I couldn’t get to your shop’s numbers just then. Ask me again in a moment.', failed: true }]); play(async a => { a.hold('box'); a.pose({}, 'sad'); a.say('Hmm, I couldn’t reach it.'); await a.wait(3000); a.hold(null); a.pose({}, 'open') }); return }
    if (j.conversation_id) setConversation(j.conversation_id)
    const answer = j.response?.trim() || 'I don’t have that in your records.'
    setTurns(l => [...l, { role: 'assistant', content: answer, actions: j.actions ?? [], proposal: proposalFrom(j.action) }])
    play(async a => { a.hold(null); a.pose({ aL: 1.2, aR: 1.2, mouth: .8 }, 'happy'); a.say(inShort(answer), 6000); await a.jump(panel.current ?? ground.current!, .86); await a.wait(1200); a.pose({}, 'open') })
  }
  // ── Handing work over ──
  async function hand(text: string) {
    const t = text.trim(); if (!t || busy) return
    setBusy(true); setSaid('')
    const r = await saveFetch('/api/owner/jobs', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ask: t }) })
    setBusy(false)
    if (!r.ok) { setSaid('I couldn’t take that on just now. Please try again.'); return }
    setQ(''); setSaid('I’m on it. Carry on, I’ll come and find you.'); void check(true)
    play(async a => { a.pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); a.say('Leave it with me.', 2600); a.burst('puff', a.A.x, a.A.y - 6, 6); await a.jump(panel.current ?? ground.current!, .3, { h: 90, flip: true }); await a.walk(.86); a.pose({}, 'open') })
  }
  // ── The owner's yes or no ──
  const top = wait?.[skip] ?? null
  async function answer(action: 'approve' | 'decline') {
    if (!top || busy) return
    setBusy(true)
    const r = await saveFetch('/api/owner/decisions', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, id: top.id, action }) })
    const j = await r.json().catch(() => null) as { error?: string; reward_window_result?: { ok?: boolean; message?: string } } | null
    setBusy(false)
    if (r.status === 428) { onOpen('/dashboard/approvals', 'Approvals'); return }
    if (!r.ok && j?.error !== 'not_waiting') { setSaid('That didn’t go through. Open it to see why.'); play(async a => { a.hold('box'); a.pose({}, 'sad'); await a.wait(2400); a.hold(null); a.pose({}, 'open') }); return }
    setWait(l => (l ?? []).filter(x => x.id !== top.id)); setSkip(0)
    if (!r.ok) { setSaid('That one was already answered.'); return }
    if (j?.reward_window_result?.ok === false) { setSaid(j.reward_window_result.message ?? 'Approved, but it could not be carried out.'); return }
    setSaid(action === 'approve' ? 'Done.' : 'Okay, I’ve dropped it.')
    if (action === 'approve') play(async a => { a.pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); a.say('Stamped!', 1600); a.burst('coin', a.A.x, a.A.y - 80, 8); await a.jump(panel.current ?? ground.current!, .86, { h: 110, flip: true }); await a.wait(500); a.pose({}, 'open') })
    else play(async a => { a.pose({ aR: 1.6 }, 'open'); a.say('No worries.', 1600); await a.wait(900); a.pose({}, 'open') })
  }

  if (!here && !open) return null
  const last = turns.length - 1, doneToday = jobs?.done_today ?? []
  return <div className={'al-desk al-' + where} data-drawn={drawn || undefined}>
    {day && <DayBox onClose={() => setOpen(false)} onAsk={() => setTab('ask')} onOpen={(r, n) => { setOpen(false); onOpen(r, n) }} onPlain={() => setTab('ask')} />}
    {open && !day && <section ref={panel} className="al-panel" data-p="panel" role="dialog" aria-label="Aria" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
      <header><h2>{thinking ? 'Having a look' : running ? `Working on ${running === 1 ? 'one thing' : running + ' things'}` : 'What can I take off your hands?'}</h2><button aria-label="Close" onClick={() => setOpen(false)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.500 5.500l-9 9" /></svg></button></header>
      <div className="al-scroll">
        {top && <article className="al-card al-ask"><p className="t">{top.title ?? 'Something needs your say'}</p>{(top.aria_reason || top.subtitle) && <p>{top.aria_reason ?? top.subtitle}</p>}
          <div className="row">{top.requires_stepup ? <button className="hot" onClick={() => onOpen('/dashboard/approvals', 'Approvals')}>Check and approve</button> : <button className="hot" disabled={busy} onClick={() => void answer('approve')}>{busy ? 'One moment…' : 'Yes, do it'}</button>}<button disabled={busy} onClick={() => void answer('decline')}>No</button>{wait && wait.length > 1 && <button className="link" onClick={() => setSkip(s => (s + 1) % wait.length)}>{skip + 1} of {wait.length}, next</button>}</div></article>}
        {said && <p role="status" className="al-said">{said}</p>}
        {!!jobs?.running.length && <div className="al-card"><p className="t">Doing now</p>{jobs.running.map(j => <div key={j.id} className={'al-job ' + j.status}><i /><span><b>{j.title}</b><small>{stepOf(j)}</small></span></div>)}</div>}
        {doneToday.length > 0 && <div className="al-card"><p className="t">Finished today</p>{doneToday.slice(0, 4).map(j => <button key={j.id} className={'al-job ' + j.status} onClick={() => onOpen(j.output_id ? '/dashboard/ask-aria?made=' + j.output_id : '/dashboard/aria', 'Ask Aria')}><i /><span><b>{j.title}</b><small>{j.status === 'failed' ? 'It didn’t work this time' : 'Ready to open'}</small></span></button>)}</div>}
        {turns.map((t, i) => <div key={i} className={'al-turn ' + t.role}>{t.role === 'user' ? t.content : <AnswerMarkdown text={t.content} idPrefix={'desk' + i} openSrc={source} onToggleSrc={setSource} />}
          {t.proposal && <StagedActionCard proposal={t.proposal} conversationId={conversation} active={i === last && !thinking} sendTurn={m => void ask(m)} prefill={m => { setQ(m); box.current?.focus() }} disabled={thinking} />}
          {t.role === 'assistant' && i === last && !t.failed && turns[i - 1]?.role === 'user' && t.actions?.some(x => x.type === 'create_job') && <button className="al-more" onClick={() => void hand(turns[i - 1].content)}>Do the full version in the background</button>}</div>)}
        {thinking && <p className="al-said" role="status">Reading your shop’s records…</p>}
        {!top && !turns.length && !running && !doneToday.length && !said && <p className="al-said">{unread ? 'I couldn’t read what’s waiting just now.' : wait === null ? 'One moment…' : 'Nothing needs you right now.'}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={e => { e.preventDefault(); void ask(q) }}>
        <input ref={box} value={q} onChange={e => setQ(e.target.value)} placeholder={findApp ? 'Ask, or say “open stock”' : 'Ask Aria anything'} aria-label="Ask or tell Aria anything" maxLength={600} />
        <div className="row"><button type="submit" className="hot" disabled={!q.trim() || thinking}>Ask</button><button type="button" disabled={!q.trim() || busy} onClick={() => void hand(q)}>Do it in the background</button></div>
      </form>
      <footer><button className="link" onClick={() => setTab('day')}>Today with Aria</button><button className="link" onClick={() => onOpen(q.trim() ? '/dashboard/ask-aria?q=' + encodeURIComponent(q.trim()) : '/dashboard/ask-aria', 'Ask Aria')}>Open the full chat</button>
        {here ? <button className="link" onClick={() => { setOpen(false); const go = () => setCompanion(false); if (aria.current) { window.setTimeout(go, 1700); play(async a => { a.pose({ aR: 2.4, mouth: 1 }, 'happy'); a.say('Call me if you need me.', 1500); await a.wait(1500) }) } else go() }}>Step off my screen</button> : !away && <button className="link" onClick={() => setCompanion(true)}>Come out on my screen</button>}</footer>
    </section>}
    <div ref={ground} className="al-ground" data-p="floor-line" aria-hidden="true" />
    {here && !drawn && !day && <button className="al-still" aria-label="Aria" onClick={() => setOpen(!open)}><AriaFace size={96} /></button>}
    <div ref={stage} className="al-stage" />
  </div>
}
