'use client'
import '@rrweb/replay/dist/style.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Replayer } from '@rrweb/replay'
import { useReader } from '@/lib/query/use-read'
import { follower, HELLO_MS, says, secret, type Act, type Channel, type FromShop, type HostState, type Refusal } from '@/lib/canopy/mirror'
import { boxOf, fieldOf } from './mirror-act'
import { wire, type Wire } from './mirror-wire'

interface Shop { id: string; name: string; state: HostState; seen: number; use: boolean }
interface Typing { node: number; label: string; text: string; options?: Array<{ value: string; label: string }>; long: boolean }
type EventLike = { type: number; timestamp: number; data?: { width?: number; height?: number } }
const SAYS: Record<HostState, string> = { live: '', locked: 'The computer is locked. You’ll see it again as soon as someone unlocks it.', closed: 'The shop hasn’t been opened on this computer yet.' }
const NO: Record<Refusal, string> = { off: 'That computer is set to watching only.', changed: 'That had just changed in the shop, so I didn’t press it. Look again, then tap.', secret: 'PINs, passwords and card numbers can only be typed at the shop.' }
/** One rule to an entry: the player adds them one by one. */
const PAD = ['.mirror-pad{background:#141a33!important;display:grid!important;place-items:center!important;min-height:100vh;width:100%!important}', '.mirror-pad::after{content:"A PIN is needed here. Only someone at the shop can type it.";color:#dfe5f7;font:600 20px system-ui,sans-serif;padding:24px;text-align:center}']

/** CANOPY-MIRROR-1 — the shop's Canopy, as it is right now. The owner looks, or presses “Use this computer” and taps: the tap is done on the shop's computer, and the picture shows what it did. The copy on this page never reacts by itself. */
export default function Watch() {
  const read = useReader(), stage = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null)
  const [shops, setShops] = useState<Shop[]>([]), [pick, setPick] = useState<string | null>(null), [err, setErr] = useState(''), [asked, setAsked] = useState(false), [showing, setShowing] = useState(false), [line, setLine] = useState(true)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null), [room, setRoom] = useState(0), [near, setNear] = useState(false), [full, setFull] = useState(false), [tryNo, setTryNo] = useState(0)
  const [using, setUsing] = useState(false), [typing, setTyping] = useState<Typing | null>(null), [told, setTold] = useState(''), [ring, setRing] = useState<{ x: number; y: number; n: number } | null>(null)
  const usingNow = useRef(false), send = useRef<(a: Act) => void>(() => {}), pics = useRef(new Map<number, string>()), drag = useRef<{ x: number; y: number; at: number; far: boolean; node: number } | null>(null), toldOff = useRef<ReturnType<typeof setTimeout>>()
  usingNow.current = using
  const tell = useCallback((t: string) => { clearTimeout(toldOff.current); setTold(t); if (t) toldOff.current = setTimeout(() => setTold(''), 6000) }, [])
  const pickNow = useRef(pick), say = useRef<(need?: boolean) => void>(() => {}), fresh = useRef(follower()), player = useRef<Replayer | null>(null)
  pickNow.current = pick
  const drop = useCallback(() => { player.current?.destroy(); player.current = null; if (stage.current) stage.current.innerHTML = ''; fresh.current = follower(); pics.current.clear(); setShowing(false); setTyping(null) }, [])

  useEffect(() => {
    let w: Wire | null = null, seq = 0, clock = 0, dead = false, turn: ReturnType<typeof setTimeout> | undefined, lastAsk = 0, Play: typeof Replayer | null = null
    const eye = Math.random().toString(36).slice(2, 10)
    const hi = (need = false) => { if (need) { if (Date.now() - lastAsk < 1500) return; lastAsk = Date.now() } void w?.say({ t: 'hi', eye, watch: pickNow.current, using: usingNow.current, ...(need ? { need } : {}) }) }
    say.current = hi
    send.current = a => { const to = pickNow.current; if (to && w) void w.say({ t: 'do', eye, to, seq: ++seq, act: a }); else tell('The line to the shop dropped. Try again in a moment.') }
    function play(events: EventLike[], anew: boolean) {
      if (!Play || !stage.current || !events.length) return
      // Played by this page's clock, the moment they land: by the shop's, one slow picture would leave everything after it late.
      const now = Math.max(Date.now(), clock + 1); events.forEach((e, i) => { clock = e.timestamp = now + i / 1000 }) // in order, and never in the player's past: that it would keep to itself
      if (anew) { // a whole screen: start clean on it, so nothing half-drawn is left behind
        const old = player.current
        const p = new Play([], { root: stage.current, liveMode: true, mouseTail: false, triggerFocus: false, showWarning: false, showDebug: false, loadTimeout: 0, pauseAnimation: false, useVirtualDom: false, insertStyleRules: PAD })
        p.on('resize', d => { const s = d as { width: number; height: number }; setSize({ w: s.width, h: s.height }) })
        p.startLive(now); player.current = p
        const past = [...stage.current.children].filter(c => c !== p.wrapper) as HTMLElement[] // the last picture stays on top until the new one is drawn
        for (const c of past) { c.style.position = 'absolute'; c.style.inset = '0'; c.style.zIndex = '1' }
        setTimeout(() => { old?.destroy(); for (const c of past) c.remove() }, 450)
        p.iframe.setAttribute('title', 'The shop’s screen'); setShowing(true)
      }
      for (const e of events) { if (e.type === 4 && e.data?.width) setSize({ w: e.data.width, h: e.data.height! }); player.current?.addEvent(e as never) }
    }
    function hear(m: FromShop) {
      if (m.t === 'here') {
        if (m.was && m.was === pickNow.current) { drop(); pickNow.current = m.id; setPick(m.id); hi(true) } // the same computer, reloaded
        setShops(l => [...l.filter(x => x.id !== m.id && x.id !== m.was), { use: m.use === true, id: m.id, name: m.name, state: m.state, seen: Date.now() }].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)))
        if (!pickNow.current) { pickNow.current = m.id; setPick(m.id); hi() }
        if (m.id === pickNow.current && m.state !== 'live') drop()
      } else if (m.t === 'gone') { setShops(l => l.filter(x => x.id !== m.id)); if (pickNow.current === m.id) { pickNow.current = null; setPick(null); drop() } }
      else if (m.t === 'did') { if (m.eye === eye && m.no) { tell(NO[m.no]); setTyping(null) } }
      else if (m.t === 'pic') { if (m.id === pickNow.current) pics.current.set(m.node, m.d) }
      else if (m.id === pickNow.current) { const f = fresh.current(m.n, m.events); if (f.need) hi(true); else play(f.play as EventLike[], f.fresh) }
    }
    async function join() {
      clearTimeout(turn); w?.close(); w = null
      try {
        const [c, lib] = await Promise.all([read<Channel>('/api/canopy/mirror', { fresh: true }), import('@rrweb/replay')]); if (dead) return
        Play = lib.Replayer
        w = await wire<FromShop>(c, 'eye', hear, on => { setLine(on); if (on) hi() })
        if (dead) { w.close(); return }
        turn = setTimeout(() => void join(), Math.max(60_000, c.until - Date.now() + 8000))
      } catch (e) { if (!dead) setErr((e as { status?: number }).status === 403 ? 'Only the owner can watch the shop.' : 'I couldn’t connect to the shop.') }
    }
    void join()
    // A phone in a pocket stops watching, so the shop stops sending.
    const beat = setInterval(() => { if (document.hidden) return; hi(); setShops(l => (l.some(x => Date.now() - x.seen > 25_000) ? l.filter(x => Date.now() - x.seen <= 25_000) : l)) }, HELLO_MS)
    const back = () => { if (!document.hidden) { fresh.current = follower(); hi(true) } }
    document.addEventListener('visibilitychange', back)
    const wait = setTimeout(() => setAsked(true), 7000)
    return () => { dead = true; clearInterval(beat); clearTimeout(turn); clearTimeout(wait); document.removeEventListener('visibilitychange', back); w?.close(); drop() }
  }, [read, drop, tell, tryNo])
  // Pictures the shop's pages draw themselves arrive beside the page; each is put in its place, again whenever the page is drawn anew.
  useEffect(() => {
    const put = new WeakMap<Node, string>(), t = setInterval(() => {
      for (const [id, d] of pics.current) {
        const e = player.current?.getMirror().getNode(id) as HTMLElement | null; if (!e) continue
        const is = `${(e as HTMLCanvasElement).width}x${(e as HTMLCanvasElement).height}:${d.length}:${d.slice(-60)}`; if (put.get(e) === is) continue
        put.set(e, is)
        if (e.tagName === 'IMG') (e as HTMLImageElement).src = d; else if (e.tagName === 'VIDEO') (e as HTMLVideoElement).poster = d
        else { // a page with its scripts off (the copy) never paints a canvas, so its picture goes behind it, by a rule the shop's own style changes can't wipe
          const c = e as HTMLCanvasElement, doc = c.ownerDocument, name = `mirror-pic-${id}`; let s = doc.getElementById(name)
          if (!s) { s = doc.createElement('style'); s.id = name; (doc.head ?? doc.documentElement).append(s) }
          const rule = s, i = new Image(); i.src = d; c.setAttribute('data-pic', String(id)) // ready before it is shown, so it never blinks
          i.onload = () => { rule.textContent = `:where(canvas[data-pic="${id}"]){display:inline-block;width:${c.width}px;height:${c.height}px}canvas[data-pic="${id}"]{background:url("${d}") center/100% 100% no-repeat!important}` }
        }
      }
    }, 250)
    return () => clearInterval(t)
  }, [])
  // The computer that was being watched stopped answering.
  useEffect(() => { if (pick && !shops.some(s => s.id === pick)) { setPick(null); drop() } }, [shops, pick, drop])
  useEffect(() => { const e = box.current; if (!e) return; const o = new ResizeObserver(() => setRoom(e.clientWidth)); o.observe(e); return () => o.disconnect() }, [])
  useEffect(() => { const f = () => setFull(document.fullscreenElement === wrap.current); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  // Turning it off in the shop, or a new computer to look at: ask that one from the start.
  const choose = (id: string) => { drop(); setUsing(false); pickNow.current = id; setPick(id); say.current(true) }

  const now = shops.find(s => s.id === pick), fit = size && room ? Math.min(1, room / size.w) : 1, by = near ? Math.max(fit * 2, 0.8) : fit
  /** What is under a finger, in the shop's own page, windows included. */
  const under = (x: number, y: number): Element | null => {
    const at = stage.current?.getBoundingClientRect(); let d = player.current?.iframe.contentDocument, e: Element | null = null; if (!at || !d) return null
    let px = (x - at.left) / by, py = (y - at.top) / by
    for (let deep = 0; d && deep < 6; deep++) { e = d.elementFromPoint(px, py); if (e?.tagName !== 'IFRAME') return e; const r: DOMRect = e.getBoundingClientRect(); px -= r.left; py -= r.top; d = (e as HTMLIFrameElement).contentDocument }
    return e
  }
  const idOf = (e: Node | null) => (e ? player.current?.getMirror().getId(e) ?? -1 : -1)
  const press = (x: number, y: number) => {
    const e = under(x, y), node = idOf(e); if (!e || node < 1) return
    if (e.closest('.mirror-pad')) { tell(NO.secret); return }
    const r = box.current!.getBoundingClientRect(); setRing({ x: x - r.left + box.current!.scrollLeft, y: y - r.top + box.current!.scrollTop, n: Date.now() }); tell('')
    const f = fieldOf(e), typed = f && !/^(checkbox|radio|button|submit|reset|file|range|color|image)$/.test(f.type)
    if (typed && secret(boxOf(f))) { tell(NO.secret); return }
    if (f?.tagName !== 'SELECT') send.current({ k: 'tap', node, says: says(e) })
    setTyping(typed ? { node: idOf(f), label: boxOf(f).label || 'Type here', text: f.value, long: f.tagName === 'TEXTAREA', ...(f.tagName === 'SELECT' ? { options: [...(f as HTMLSelectElement).options].map(o => ({ value: o.value, label: o.text })) } : {}) } : null)
  }
  const type = (text: string, enter = false) => { if (typing) { send.current({ k: 'type', node: typing.node, text, enter }); setTyping(null) } }
  const scroll = (dy: number) => { const r = box.current?.getBoundingClientRect(), n = r ? idOf(under(r.left + r.width / 2, r.top + r.height / 2)) : -1; if (n > 0) send.current({ k: 'scroll', node: n, dy }) }
  const mayUse = !!now?.use, use = (on: boolean) => { usingNow.current = on; setUsing(on); setTyping(null); tell(''); say.current() }
  const note = err ? '' : now && now.state !== 'live' ? SAYS[now.state] : now ? 'Getting the shop’s screen…' : asked ? '' : 'Looking for the shop’s computer…'
  const btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, border: '1px solid var(--border-default, rgba(127,127,127,.35))', background: 'transparent', color: 'var(--text-primary)', font: 'inherit', fontWeight: 600, cursor: 'pointer' }
  return <main style={{ padding: 'clamp(16px, 3vw, 32px)', maxWidth: 1500, margin: '0 auto', color: 'var(--text-primary)' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 16 }}>
      <div style={{ flex: '1 1 220px' }}><h1 style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>Watch the shop</h1>
        <p role="status" style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>{showing && now ? <><i aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 8, background: line ? '#2fae74' : '#c98a3a', marginRight: 8 }} />{line ? `${now.name}, live` : 'Reconnecting…'}</> : 'See exactly what’s on the shop’s Canopy, from anywhere.'}</p></div>
      {shops.length > 1 && <div role="group" aria-label="Computer" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{shops.map((s, i) => <button key={s.id} style={{ ...btn, background: s.id === pick ? 'var(--bg-elevated, rgba(127,127,127,.2))' : 'transparent' }} aria-pressed={s.id === pick} onClick={() => choose(s.id)}>{shops.filter(x => x.name === s.name).length > 1 ? `${s.name} ${i + 1}` : s.name}</button>)}</div>}
      {showing && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{mayUse && <button style={{ ...btn, ...(using ? { background: '#ffd9a0', color: '#3a2608', borderColor: '#ffd9a0' } : {}) }} aria-pressed={using} onClick={() => use(!using)}>{using ? 'Stop using it' : 'Use this computer'}</button>}<button style={btn} aria-pressed={near} onClick={() => setNear(n => !n)}>{near ? 'Whole screen' : 'Closer'}</button>{typeof document !== 'undefined' && document.fullscreenEnabled && <button style={btn} onClick={() => void Promise.resolve(full ? document.exitFullscreen() : wrap.current?.requestFullscreen()).catch(() => {})}>{full ? 'Leave full screen' : 'Full screen'}</button>}</div>}
    </div>
    <div ref={wrap} style={{ background: '#0d1328', borderRadius: full ? 0 : 16, overflow: 'hidden', display: 'grid', alignItems: 'center' }}>
      <div ref={box} style={{ overflow: near ? 'auto' : 'hidden', maxHeight: full ? '100vh' : '78vh', overscrollBehavior: 'contain', position: 'relative', minHeight: showing ? undefined : 260 }}>
        {!showing && <div style={{ minHeight: 260, display: 'grid', placeContent: 'center', gap: 14, justifyItems: 'center', padding: 28, textAlign: 'center', color: '#dfe5f7', fontSize: 16, lineHeight: 1.5 }}>
          {note && <p style={{ margin: 0, maxWidth: 420 }}>{note}</p>}
          {err && <><p role="alert" style={{ margin: 0 }}>{err}</p><button style={{ ...btn, color: '#fff', borderColor: 'rgba(255,255,255,.4)' }} onClick={() => { setErr(''); setAsked(false); setTryNo(n => n + 1) }}>Try again</button></>}
          {!note && !err && <><p style={{ margin: 0, maxWidth: 440 }}>No computer in the shop is running Canopy right now. When one is, it appears here by itself.</p><p style={{ margin: 0, maxWidth: 440, color: '#a9b4d6' }}>If it is running, check on that computer that Look, then “Let the owner watch”, is on.</p></>}
        </div>}
        <div style={{ width: size ? size.w * by : undefined, height: size && showing ? size.h * by : 0, overflow: 'hidden', position: 'relative' }}><div ref={stage} style={{ transform: `scale(${by})`, transformOrigin: '0 0', width: size?.w, height: size?.h, pointerEvents: 'none' }} />
          {/* Glass over the copy: nothing in it can be pressed or followed by mistake. */}
          {showing && <div data-glass="" style={{ position: 'absolute', inset: 0, zIndex: 5, cursor: using ? 'pointer' : 'default', touchAction: using && !near ? 'none' : 'auto' }}
            onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY, at: 0, far: false, node: using ? idOf(under(e.clientX, e.clientY)) : -1 } }}
            onPointerMove={e => { const g = drag.current; if (!g) return; const dy = g.y - e.clientY; if (!g.far && Math.hypot(e.clientX - g.x, dy) > 10) g.far = true; if (g.far && using && !near && Date.now() - g.at > 120 && dy) { g.at = Date.now(); g.y = e.clientY; if (g.node > 0) send.current({ k: 'scroll', node: g.node, dy: dy / by }) } }}
            onPointerCancel={() => { drag.current = null }}
            onPointerUp={e => { const g = drag.current; drag.current = null; if (!g || g.far) return; if (using) press(e.clientX, e.clientY); else tell(mayUse ? 'You’re only looking. Press “Use this computer” to tap things in the shop.' : 'You’re only looking: that computer is set to watching only.') }}
            onWheel={e => { if (!using || near) return; const n = idOf(under(e.clientX, e.clientY)), g = drag.current; if (n > 0 && !(g && Date.now() - g.at < 120)) send.current({ k: 'scroll', node: n, dy: e.deltaY * 2 }) }} />}
          {ring && <i key={ring.n} aria-hidden="true" onAnimationEnd={() => setRing(null)} style={{ position: 'absolute', left: ring.x - 22, top: ring.y - 22, width: 44, height: 44, borderRadius: 44, border: '3px solid #ffd9a0', zIndex: 6, pointerEvents: 'none', animation: 'mirror-ring .9s ease-out forwards' }} />}</div>
      </div>
    </div>
    <style>{'@keyframes mirror-ring{from{transform:scale(.4);opacity:1}to{transform:scale(1.3);opacity:0}}'}</style>
    {told && <p role="alert" style={{ margin: '12px 0 0', padding: '12px 16px', borderRadius: 12, background: 'var(--bg-elevated, rgba(127,127,127,.2))', fontWeight: 600 }}>{told}</p>}
    {using && showing && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
      {typing ? typing.options ? <div role="group" aria-label={typing.label} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{typing.options.map(o => <button key={o.value} style={btn} aria-pressed={o.value === typing.text} onClick={() => type(o.value)}>{o.label}</button>)}</div>
        : <form style={{ display: 'flex', flexWrap: 'wrap', gap: 8, flex: '1 1 100%' }} onSubmit={e => { e.preventDefault(); type(typing.text) }}><input autoFocus key={typing.node} aria-label={typing.label} placeholder={typing.label} value={typing.text} onChange={e => setTyping({ ...typing, text: e.target.value })} style={{ ...btn, flex: '1 1 200px', fontSize: 16, fontWeight: 400, cursor: 'text' }} /><button style={btn} type="submit">Put it in</button>{!typing.long && <button style={btn} type="button" onClick={() => type(typing.text, true)}>Put it in and press Enter</button>}</form>
        : <><button style={btn} onClick={() => scroll(-420)}>Scroll up</button><button style={btn} onClick={() => scroll(420)}>Scroll down</button></>}
    </div>}
    <p style={{ margin: '14px 0 0', color: 'var(--text-secondary)', fontSize: 14, maxWidth: 700 }}>{using ? 'What you tap happens on the shop’s computer, for real, sales included. Its screen shows “Owner is using this computer”.' : 'You’re only looking: nothing you press on the picture touches the shop. Its screen shows “Owner is watching” while you do.'} PINs, passwords and card numbers stay in the shop, and nothing is recorded.</p>
  </main>
}
