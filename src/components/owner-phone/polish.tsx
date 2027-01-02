'use client'
/** ARIA-PHONE-4 — the home screen with sales first, the weather behind a small button, and news that can be cleared with one long press. Everything here moves with transform and opacity only. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, CloudOff } from 'lucide-react'
import type { TileData } from '@/lib/owner-app/phone-data'
import { ahead, hours, week } from '@/lib/owner-phone/live'
import { buzz, reduced } from '@/lib/owner-phone/motion'
import { sky, type Weather } from './cards'
import { useHold, type OnHold, type Tile } from './looks'

const dollars = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('en-AU')

/** The small weather button. It always opens the full weather, which says so when there is no address or no answer. */
export function WeatherPill({ w, place, open }: { w: Weather | null; place: boolean; open: () => void }) {
  const t = w?.current?.temperature_2m, hi = w?.daily?.temperature_2m_max?.[0], s = sky(w?.current?.weather_code, w?.current?.is_day !== 0), I = s?.[1] ?? CloudOff
  const say = !place ? 'Weather. No address saved' : t === undefined ? (w ? 'The weather did not load' : 'Weather') : 'Weather. ' + Math.round(t) + ' degrees, ' + (s?.[0].toLowerCase() ?? '') + (hi !== undefined ? ', high of ' + Math.round(hi) : '')
  return <button type="button" className="ap-wx" aria-label={say} onClick={open}>{(t !== undefined || !place || w) && <I size={20} strokeWidth={1.9} aria-hidden="true" />}{t === undefined ? <b>{!place || w ? 'No weather' : '…'}</b> : <><b>{Math.round(t)}°</b>{hi !== undefined && <span>high {Math.round(hi)}°</span>}</>}</button>
}
export const DateRow = ({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) => <div className="ap-date"><h1 data-long={title.length > 20 ? 2 : title.length > 18 ? 1 : undefined}><span>{title}</span>{sub && <small>{sub}</small>}</h1>{children}</div>

export interface FullWeather extends Omit<Weather, 'daily'> {
  current?: { time?: string; temperature_2m?: number; weather_code?: number; is_day?: number }
  hourly?: { time?: string[]; temperature_2m?: number[]; weather_code?: number[]; is_day?: number[] }
  daily?: { time?: string[]; weather_code?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_probability_max?: (number | null)[] } | null
}
const hourName = (iso: string) => { const h = Number(iso.slice(11, 13)); return (h % 12 || 12) + (h < 12 ? ' am' : ' pm') }
/** Now, the next twelve hours and the week. */
export function WeatherFull({ w, label, again }: { w: FullWeather | null; label: string; again: () => void }) {
  const t = w?.current?.temperature_2m, s = sky(w?.current?.weather_code, w?.current?.is_day !== 0), d = w?.daily, h = w?.hourly, I = s?.[1]
  if (!w) return <p className="ap-mu">Looking outside</p>
  if (t === undefined) return <><p className="ap-mu">The weather did not load.</p><button type="button" className="ap-btn" onClick={again}>Try again</button></>
  const from = Math.max(0, (h?.time ?? []).findIndex(x => x.slice(0, 13) >= (w.current?.time ?? '').slice(0, 13))), at = (h?.time ?? []).slice(from, from + 12)
  const lows = d?.temperature_2m_min ?? [], highs = d?.temperature_2m_max ?? [], low = Math.min(...lows), span = Math.max(1, Math.max(...highs) - low)
  return <>
    <div className="ap-wnow"><p>{label}</p><strong>{Math.round(t)}°</strong>{I && <I size={56} strokeWidth={1.4} aria-hidden="true" />}<span>{s?.[0]}{highs.length > 0 && lows.length > 0 && '. High ' + Math.round(highs[0]) + '°, low ' + Math.round(lows[0]) + '°'}</span></div>
    {at.length > 0 && <><h2>Next hours</h2><div className="ap-wh" tabIndex={0} role="group" aria-label="Next hours">{at.map((x, i) => { const g = sky(h?.weather_code?.[from + i], h?.is_day?.[from + i] !== 0), J = g?.[1]; return <span key={x}><small>{i ? hourName(x) : 'Now'}</small>{J && <J size={22} strokeWidth={1.8} role="img" aria-label={g![0]} />}<b>{Math.round(i ? h?.temperature_2m?.[from + i] ?? 0 : t)}°</b></span> })}</div></>}
    {!!d?.time?.length && <><h2>This week</h2><div className="ap-ls">{d.time.map((x, i) => { const g = sky(d.weather_code?.[i]), J = g?.[1], rain = d.precipitation_probability_max?.[i]; return (
      <div key={x} className="ap-wd7"><b>{i ? new Date(x + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' }) : 'Today'}</b>{J && <J size={22} strokeWidth={1.8} role="img" aria-label={g![0]} />}<em>{rain != null ? rain + '% rain' : ''}</em><span>{Math.round(lows[i])}°</span><i><u style={{ left: ((lows[i] - low) / span) * 100 + '%', right: 100 - ((highs[i] - low) / span) * 100 + '%' }} /></i><span>{Math.round(highs[i])}°</span></div>) })}</div></>}
  </>
}

/** Takings, today or the last seven days. Tap opens the whole story, hold offers its size; the two buttons only change what is drawn. */
export function SalesCard({ t, onHold, sales, tile, failed, asOf }: { t: Tile; onHold: OnHold; sales: { total: number; count: number } | null; tile: TileData | null; failed: boolean; asOf: string }) {
  const [seven, setSeven] = useState(false)
  const wk = tile?.days?.length && tile.date ? week(tile.days, tile.date) : null, bars = seven ? wk?.bars ?? [] : tile?.by_hour && tile.hour !== undefined ? hours(tile.by_hour, tile.opens_hour ?? null, tile.hour) : [], top = Math.max(...bars.map(b => b.value), 1), many = bars.length > 9
  const total = seven ? (wk ? dollars(wk.total) : null) : sales ? dollars(sales.total) : null
  const line = seven ? wk?.line ?? 'The last 7 days did not load' : sales ? (ahead(tile) ?? sales.count + (sales.count === 1 ? ' sale' : ' sales') + ' so far') + (asOf ? '. ' + asOf : '') : failed ? 'Could not read sales' : 'Reading the till'
  return (
    <div className="ap-sales"><i className="ap-glare" aria-hidden="true" />
      <button type="button" className="ap-hit" aria-label={(seven ? 'Last 7 days' : 'Sales today') + ', ' + (total ?? 'missing') + '. ' + line} {...useHold(t, onHold)} />
      <div className="ap-tabs" role="group" aria-label="Sales for">{[['Today', false], ['Week', true]].map(([n, v]) => <button type="button" key={n as string} aria-pressed={seven === v} onClick={() => { buzz(4); setSeven(v as boolean) }}><span>{n}</span></button>)}<em>{tile?.open !== undefined ? tile.open ?? 'No opening hours saved' : ''}</em></div>
      <div className="ap-total"><p><strong>{total ?? (failed ? 'No signal' : '…')}</strong><span>{line}</span></p>
        <div className="ap-cols" data-many={many || undefined} aria-hidden="true">{bars.map((b, i) => <span key={(seven ? 'w' : 'd') + b.say}><i data-now={b.now || undefined} style={{ height: 8 + 62 * (b.value / top) + '%' }} /><small>{many && (bars.length - 1 - i) % 2 ? ' ' : b.label}</small></span>)}{!bars.length && tile && !seven && <small>No sales yet</small>}</div>
      </div>
    </div>
  )
}

export interface Ask2 { key: string; icon: ReactNode; title: string; sub: string; run: () => void }
/** The first two things that need an answer, each in full, and a way to the rest. */
export function WaitingCard({ rows, more, seeAll, empty }: { rows: Ask2[]; more: number; seeAll: () => void; empty: { title: string; sub: string } | null }) {
  if (empty) return <div className="ap-two none"><button type="button" onClick={seeAll}><span><b>{empty.title}</b><small>{empty.sub}</small></span><ChevronRight size={18} aria-hidden="true" /></button></div>
  return <div className="ap-two">{rows.map((r, i) => <div key={r.key} data-short={r.title.length < 27 || undefined}><button type="button" onClick={r.run}>{r.icon}<span><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</span>{!(more > 0 && i === rows.length - 1) && <ChevronRight size={18} aria-hidden="true" />}</button>{more > 0 && i === rows.length - 1 && <button type="button" className="more" aria-label={'See all. ' + more + ' more waiting'} onClick={seeAll}>{more} more</button>}</div>)}</div>
}

const HOLD = 800
/**
 * Hold to clear. Let go early and nothing happens. The rows fly into the button, and only then does the list change: `clear` hides them on this phone and
 * answers nothing. A keyboard or a screen reader presses it once.
 */
export function HoldToClear({ count, rows, clear }: { count: number; rows: () => HTMLElement[]; clear: () => void }) {
  const me = useRef<HTMLButtonElement>(null), s = useRef({ timer: 0, gone: false, down: false, done: false }), [on, setOn] = useState(false)
  useEffect(() => () => window.clearTimeout(s.current.timer), [])
  // the list only changes once the thumb is up: whatever moves into its place must not be tapped by it
  const finish = () => { if (s.current.done && !s.current.down) window.setTimeout(clear, 60) }
  const fly = () => {
    if (s.current.gone) return
    s.current.gone = true; buzz(18)
    const b = me.current!.getBoundingClientRect(), list = rows()
    if (reduced() || !list.length) { s.current.done = true; finish(); return }
    void Promise.allSettled(list.map((e, i) => { const r = e.getBoundingClientRect(); return e.animate([{ transform: 'scale(.97,.9)', opacity: 1 }, { transform: 'translate3d(0,' + (b.top + b.height / 2 - r.top - r.height / 2) + 'px,0) scale(.12)', opacity: 0 }], { duration: 420, delay: (list.length - 1 - i) * 45, easing: 'cubic-bezier(.5,0,.75,.4)', fill: 'forwards' }).finished })).then(() => { s.current.done = true; finish() })
  }
  const stop = () => { window.clearTimeout(s.current.timer); setOn(false); const was = s.current.down; s.current.down = false; if (!s.current.gone) { for (const e of rows()) e.style.transform = '' } else if (was) finish() }
  const start = (e: React.PointerEvent) => { if (!e.isPrimary || e.button > 0 || s.current.gone) return; s.current.down = true; buzz(5); setOn(true); if (!reduced()) for (const r of rows()) r.style.transform = 'scale(.97,.9)'; s.current.timer = window.setTimeout(fly, HOLD) }
  return (
    <button ref={me} type="button" className="ap-hold" data-on={on || undefined} onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onContextMenu={e => e.preventDefault()} onClick={e => { if (e.detail === 0) fly() }}>
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><circle cx="16" cy="16" r="14" /><circle cx="16" cy="16" r="14" /></svg>
      {on ? 'Keep holding' : 'Hold to clear the news'}<span className="ap-sr">, {count} {count === 1 ? 'item' : 'items'}. Nothing is deleted</span>
    </button>
  )
}

/**
 * The dock grows under the thumb. Slide along it and let go over an app to open it. Sizes are written straight to the icons, never through React, so nothing is
 * drawn again while the thumb moves. An upward push is still Search: the page tells us by cancelling or by moving away.
 */
export function useDock() {
  const nav = useRef<HTMLElement>(null), name = useRef<HTMLSpanElement>(null), g = useRef({ id: -1, x: 0, y: 0, moved: false, done: -1e9, at: [] as { b: HTMLElement; ic: HTMLElement; x: number }[] })
  const grow = (x: number | null) => {
    let near = -1, best = 0
    g.current.at.forEach((a, i) => { const k = x === null ? 0 : Math.exp(-((a.x - x) ** 2) / (2 * 62 * 62)); if (k > best) { best = k; near = i } a.ic.style.transform = k > 0.01 ? 'translate3d(0,' + -10 * k + 'px,0) scale(' + (1 + 0.26 * k) + ')' : '' })
    const n = name.current, a = g.current.at[near]
    if (n) { if (a && best > 0.72 && g.current.moved) { n.textContent = a.b.querySelector('span:last-child')?.textContent ?? ''; n.style.transform = 'translate3d(' + (a.x - (nav.current?.getBoundingClientRect().left ?? 0)) + 'px,0,0) translateX(-50%)'; n.style.opacity = '1' } else n.style.opacity = '0' }
    return best > 0.72 ? near : -1
  }
  const off = () => { if (g.current.id < 0) return; g.current.id = -1; grow(null) }
  return {
    name,
    on: {
      ref: nav,
      onPointerDown: (e: React.PointerEvent) => { if (!e.isPrimary || e.button > 0 || reduced()) return; g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, done: -1e9, at: [...nav.current!.querySelectorAll<HTMLElement>('.ap-app')].map(b => { const r = b.getBoundingClientRect(); return { b, ic: b.querySelector<HTMLElement>('.ap-ic')!, x: r.left + r.width / 2 } }) }; try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* already gone */ } grow(e.clientX) },
      onPointerMove: (e: React.PointerEvent) => { const c = g.current; if (e.pointerId !== c.id) return; const up = Math.abs(e.clientY - c.y); if (up > 6 && up > Math.abs(e.clientX - c.x) * 1.1) { off(); return } if (Math.abs(e.clientX - c.x) > 12) c.moved = true; grow(e.clientX) },
      onPointerUp: (e: React.PointerEvent) => { const c = g.current; if (e.pointerId !== c.id) return; const b = c.at[grow(e.clientX)]?.b; off(); c.done = e.timeStamp; b?.click() },
      onPointerCancel: off, onLostPointerCapture: off,
      // the app under the thumb was opened above, so the thumb's own click must not open it, or the one it started on, a second time
      onClickCapture: (e: React.MouseEvent) => { if (e.nativeEvent.isTrusted && e.detail > 0 && e.timeStamp - g.current.done < 400) { e.preventDefault(); e.stopPropagation() } },
    },
  }
}
