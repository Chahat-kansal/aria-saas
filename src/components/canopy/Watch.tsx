'use client'
import '@rrweb/replay/dist/style.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Replayer } from '@rrweb/replay'
import { useReader } from '@/lib/query/use-read'
import { follower, HELLO_MS, type Channel, type FromShop, type HostState } from '@/lib/canopy/mirror'
import { wire, type Wire } from './mirror-wire'

interface Shop { id: string; name: string; state: HostState; seen: number }
type EventLike = { type: number; timestamp: number; data?: { width?: number; height?: number } }
const SAYS: Record<HostState, string> = { live: '', locked: 'The computer is locked. You’ll see it again as soon as someone unlocks it.', closed: 'The shop hasn’t been opened on this computer yet.', private: 'Someone is typing a PIN, so the screen is hidden for a moment.' }

/** CANOPY-MIRROR-1 — the shop's Canopy, as it is right now. For looking only: nothing pressed here reaches the shop. */
export default function Watch() {
  const read = useReader(), stage = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null)
  const [shops, setShops] = useState<Shop[]>([]), [pick, setPick] = useState<string | null>(null), [err, setErr] = useState(''), [asked, setAsked] = useState(false), [showing, setShowing] = useState(false), [line, setLine] = useState(true)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null), [room, setRoom] = useState(0), [near, setNear] = useState(false), [full, setFull] = useState(false), [tryNo, setTryNo] = useState(0)
  const pickNow = useRef(pick), say = useRef<(need?: boolean) => void>(() => {}), fresh = useRef(follower()), player = useRef<Replayer | null>(null)
  pickNow.current = pick
  const drop = useCallback(() => { player.current?.destroy(); player.current = null; if (stage.current) stage.current.innerHTML = ''; fresh.current = follower(); setShowing(false) }, [])

  useEffect(() => {
    let w: Wire | null = null, dead = false, turn: ReturnType<typeof setTimeout> | undefined, lastAsk = 0, Play: typeof Replayer | null = null
    const eye = Math.random().toString(36).slice(2, 10)
    const hi = (need = false) => { if (need) { if (Date.now() - lastAsk < 1500) return; lastAsk = Date.now() } void w?.say({ t: 'hi', eye, watch: pickNow.current, ...(need ? { need } : {}) }) }
    say.current = hi
    function play(events: EventLike[], anew: boolean) {
      if (!Play || !stage.current || !events.length) return
      const from = events[0].timestamp
      if (anew) { // a whole screen: start clean on it, so nothing half-drawn is left behind
        const old = player.current
        const p = new Play([], { root: stage.current, liveMode: true, mouseTail: false, triggerFocus: false, showWarning: false, showDebug: false, loadTimeout: 0, pauseAnimation: false })
        p.on('resize', d => { const s = d as { width: number; height: number }; setSize({ w: s.width, h: s.height }) })
        p.startLive(from - 150); player.current = p
        const past = [...stage.current.children].filter(c => c !== p.wrapper) as HTMLElement[] // the last picture stays on top until the new one is drawn
        for (const c of past) { c.style.position = 'absolute'; c.style.inset = '0'; c.style.zIndex = '1' }
        setTimeout(() => { old?.destroy(); for (const c of past) c.remove() }, 450)
        p.enableInteract(); p.iframe.setAttribute('title', 'The shop’s screen'); setShowing(true)
      }
      for (const e of events) { if (e.type === 4 && e.data?.width) setSize({ w: e.data.width, h: e.data.height! }); player.current?.addEvent(e as never) }
    }
    function hear(m: FromShop) {
      if (m.t === 'here') {
        if (m.was && m.was === pickNow.current) { drop(); pickNow.current = m.id; setPick(m.id); hi(true) } // the same computer, reloaded
        setShops(l => [...l.filter(x => x.id !== m.id && x.id !== m.was), { id: m.id, name: m.name, state: m.state, seen: Date.now() }].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)))
        if (!pickNow.current) { pickNow.current = m.id; setPick(m.id); hi() }
        if (m.id === pickNow.current && m.state !== 'live') drop()
      } else if (m.t === 'gone') { setShops(l => l.filter(x => x.id !== m.id)); if (pickNow.current === m.id) { pickNow.current = null; setPick(null); drop() } }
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
  }, [read, drop, tryNo])
  // The computer that was being watched stopped answering.
  useEffect(() => { if (pick && !shops.some(s => s.id === pick)) { setPick(null); drop() } }, [shops, pick, drop])
  useEffect(() => { const e = box.current; if (!e) return; const o = new ResizeObserver(() => setRoom(e.clientWidth)); o.observe(e); return () => o.disconnect() }, [])
  useEffect(() => { const f = () => setFull(document.fullscreenElement === wrap.current); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  // Turning it off in the shop, or a new computer to look at: ask that one from the start.
  const choose = (id: string) => { drop(); pickNow.current = id; setPick(id); say.current(true) }

  const now = shops.find(s => s.id === pick), fit = size && room ? Math.min(1, room / size.w) : 1, by = near ? Math.max(fit * 2, 0.8) : fit
  const note = err ? '' : now && now.state !== 'live' ? SAYS[now.state] : now ? 'Getting the shop’s screen…' : asked ? '' : 'Looking for the shop’s computer…'
  const btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, border: '1px solid var(--border-default, rgba(127,127,127,.35))', background: 'transparent', color: 'var(--text-primary)', font: 'inherit', fontWeight: 600, cursor: 'pointer' }
  return <main style={{ padding: 'clamp(16px, 3vw, 32px)', maxWidth: 1500, margin: '0 auto', color: 'var(--text-primary)' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 16 }}>
      <div style={{ flex: '1 1 220px' }}><h1 style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>Watch the shop</h1>
        <p role="status" style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>{showing && now ? <><i aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 8, background: line ? '#2fae74' : '#c98a3a', marginRight: 8 }} />{line ? `${now.name}, live` : 'Reconnecting…'}</> : 'See exactly what’s on the shop’s Canopy, from anywhere.'}</p></div>
      {shops.length > 1 && <div role="group" aria-label="Computer" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{shops.map((s, i) => <button key={s.id} style={{ ...btn, background: s.id === pick ? 'var(--bg-elevated, rgba(127,127,127,.2))' : 'transparent' }} aria-pressed={s.id === pick} onClick={() => choose(s.id)}>{shops.filter(x => x.name === s.name).length > 1 ? `${s.name} ${i + 1}` : s.name}</button>)}</div>}
      {showing && <div style={{ display: 'flex', gap: 8 }}><button style={btn} aria-pressed={near} onClick={() => setNear(n => !n)}>{near ? 'Whole screen' : 'Closer'}</button>{typeof document !== 'undefined' && document.fullscreenEnabled && <button style={btn} onClick={() => void Promise.resolve(full ? document.exitFullscreen() : wrap.current?.requestFullscreen()).catch(() => {})}>{full ? 'Leave full screen' : 'Full screen'}</button>}</div>}
    </div>
    <div ref={wrap} style={{ background: '#0d1328', borderRadius: full ? 0 : 16, overflow: 'hidden', display: 'grid', alignItems: 'center' }}>
      <div ref={box} style={{ overflow: near ? 'auto' : 'hidden', maxHeight: full ? '100vh' : '78vh', overscrollBehavior: 'contain', position: 'relative', minHeight: showing ? undefined : 260 }}>
        {!showing && <div style={{ minHeight: 260, display: 'grid', placeContent: 'center', gap: 14, justifyItems: 'center', padding: 28, textAlign: 'center', color: '#dfe5f7', fontSize: 16, lineHeight: 1.5 }}>
          {note && <p style={{ margin: 0, maxWidth: 420 }}>{note}</p>}
          {err && <><p role="alert" style={{ margin: 0 }}>{err}</p><button style={{ ...btn, color: '#fff', borderColor: 'rgba(255,255,255,.4)' }} onClick={() => { setErr(''); setAsked(false); setTryNo(n => n + 1) }}>Try again</button></>}
          {!note && !err && <><p style={{ margin: 0, maxWidth: 440 }}>No computer in the shop is running Canopy right now. When one is, it appears here by itself.</p><p style={{ margin: 0, maxWidth: 440, color: '#a9b4d6' }}>If it is running, check on that computer that Look, then “Let the owner watch”, is on.</p></>}
        </div>}
        <div style={{ width: size ? size.w * by : undefined, height: size && showing ? size.h * by : 0, overflow: 'hidden' }}><div ref={stage} style={{ transform: `scale(${by})`, transformOrigin: '0 0', width: size?.w, height: size?.h, pointerEvents: 'none' }} /></div>
      </div>
    </div>
    <p style={{ margin: '14px 0 0', color: 'var(--text-secondary)', fontSize: 14, maxWidth: 700 }}>You’re only looking: nothing you press here touches the shop. The shop’s screen shows “Owner is watching” while you do. PINs, passwords and card numbers are hidden, and nothing is recorded.</p>
  </main>
}
