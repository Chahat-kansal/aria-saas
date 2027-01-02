'use client'
/** ARIA-PHONE-2 — the three home screens. The same apps, the same order and the same gestures; only how they are laid out changes. */
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Check, ChevronRight, Maximize2, Minus } from 'lucide-react'
import { badgeText, type PhoneApp } from '@/lib/owner-phone/apps'
import { pack, type Look, type Saved } from '@/lib/owner-phone/layout'
import { buzz, reduced } from '@/lib/owner-phone/motion'
import { Glyph, PhoneIcon, toneColor, toneTop, WorkRing, type Tone } from './icons'

export interface Tile { key: string; label: string; tone: Tone; icon?: string; img?: string; badge?: number; line?: string | null; run: (el?: HTMLElement) => void; app?: PhoneApp }
export type OnHold = (t: Tile, at: DOMRect, el: HTMLElement) => void

/** Tap opens, hold asks what to do with it. A thumb that moves is scrolling, however slowly: never a long press. */
export function useHold(t: Tile, onHold?: OnHold, onTouch?: (t: Tile) => void) {
  const hold = useRef({ timer: 0, held: false, x: 0, y: 0, at: 0, still: false })
  const clear = () => window.clearTimeout(hold.current.timer)
  return {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { const el = e.currentTarget; clear(); onTouch?.(t); Object.assign(hold.current, { held: false, x: e.clientX, y: e.clientY, at: e.timeStamp, still: true }); if (onHold) hold.current.timer = window.setTimeout(() => { hold.current.held = true; buzz(12); onHold(t, el.getBoundingClientRect(), el) }, 420) },
    onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 6) { hold.current.still = false; clear() } },
    // a phone busy with something else can be late with its timer: how long the thumb was really down decides, so a hold never opens the app instead
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => { clear(); const h = hold.current; if (onHold && !h.held && h.still && e.timeStamp - h.at >= 420) { h.held = true; buzz(12); onHold(t, e.currentTarget.getBoundingClientRect(), e.currentTarget) } },
     onPointerCancel: clear, onPointerLeave: clear,
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => { e.preventDefault(); if (onHold && !hold.current.held) { clear(); hold.current.held = true; onHold(t, e.currentTarget.getBoundingClientRect(), e.currentTarget) } },
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => { if (hold.current.held) { hold.current.held = false; return } t.run(e.currentTarget) },
  }
}
const spoken = (t: Tile) => t.label + (t.badge ? ', ' + t.badge + ' waiting' : '') + (t.line ? '. ' + t.line : '')
const Pic = ({ t, size }: { t: Tile; size?: number }) => (t.img ? <img src={t.img} alt="" draggable={false} width={size} height={size} /> : <PhoneIcon id={t.icon} tone={t.tone} size={size} />)
export function AppTile({ t, onHold, onTouch, ring }: { t: Tile; onHold?: OnHold; onTouch?: (t: Tile) => void; ring?: number | null }) {
  return (
    <button type="button" className="ap-app" aria-label={t.label + (t.badge ? ', ' + t.badge + ' waiting' : '')} {...useHold(t, onHold, onTouch)}>
      <span className="ap-ic" data-up={!!t.badge || undefined}><Pic t={t} />{ring !== undefined && <WorkRing part={ring} />}{!!t.badge && <span className="ap-n" aria-hidden="true">{badgeText(t.badge)}</span>}</span>
      <span>{t.label}</span>
    </button>
  )
}
export function LibraryRow({ t, onHold, onTouch }: { t: Tile; onHold: OnHold; onTouch?: (t: Tile) => void }) {
  return <button type="button" className="ap-r" {...useHold(t, onHold, onTouch)}><span className="ap-ic s"><PhoneIcon id={t.icon} tone={t.tone} /></span><span><span><b>{t.label}</b></span><ChevronRight size={18} aria-hidden="true" /></span></button>
}

/** When icons change places each one slides from where it was. Places are read from the layout, so it works on every page at once. */
function useSlide(box: RefObject<HTMLElement>, order: string, on: boolean) {
  const was = useRef(new Map<string, [number, number]>())
  useLayoutEffect(() => {
    const now = new Map<string, [number, number]>()
    box.current?.querySelectorAll<HTMLElement>('[data-k]').forEach(e => {
      const k = e.dataset.k!, p: [number, number] = [e.offsetLeft, e.offsetTop], o = was.current.get(k)
      now.set(k, p)
      if (on && o && (o[0] !== p[0] || o[1] !== p[1]) && !reduced()) e.animate([{ translate: o[0] - p[0] + 'px ' + (o[1] - p[1]) + 'px' }, { translate: '0 0' }], { duration: 340, easing: 'cubic-bezier(.25,.9,.25,1)' })
    })
    was.current = now
  }, [box, order, on])
}

export interface HomeProps {
  /** The order things are written on the page in. While arranging it stays as it was, because an element that moves in the page drops the touch that is holding it. */
  dom: string[]; order: string[]; tiles: Map<string, Tile>; cards: Record<string, { label: string; still?: boolean; view: (wide: boolean) => ReactNode }>; saved: Saved; editing: boolean
  onHold: OnHold; onTouch: (t: Tile) => void; remove: (key: string) => void; resize: (key: string) => void; canRemove: (key: string) => boolean; scroller: RefObject<HTMLDivElement>; onScroll: (e: React.UIEvent<HTMLDivElement>) => void
}
const Edit = ({ k, p, name, still }: { k: string; p: HomeProps; name: string; still?: boolean }) => <>
  {p.canRemove(k) && <button type="button" className="ap-rm" aria-label={'Remove ' + name} onClick={() => p.remove(k)}><Minus size={16} strokeWidth={3} aria-hidden="true" /></button>}
  {!still && (k.startsWith('w:') || p.saved.look === 'tiles') && <button type="button" className="ap-rs" aria-label={'Change the size of ' + name} onClick={() => p.resize(k)}><Maximize2 size={14} strokeWidth={2.8} aria-hidden="true" /></button>}
</>

const inDom = <T extends { key: string }>(l: T[], dom: string[]) => { const at = new Map(dom.map((k, i) => [k, i])); return [...l].sort((a, b) => (at.get(a.key) ?? 999) - (at.get(b.key) ?? 999)) }
/** Pages that turn sideways: cards and icons on four columns. */
export function GridHome({ rows, sheets, ...p }: HomeProps & { rows: number; sheets: ReturnType<typeof pack> }) {
  useSlide(p.scroller, p.order.join() + p.saved.wide.join() + rows, p.editing)
  return (
    <div ref={p.scroller} className="ap-pages" onScroll={p.onScroll} style={{ ['timelineScope' as string]: sheets.map((_, i) => '--pg' + i).join(',') || undefined }}>
      {sheets.map((_, i) => <div className="ap-page" key={i} data-page={i} style={{ ['viewTimelineName' as string]: '--pg' + i }} />)}
      <div className="ap-board">
        {inDom(sheets.flatMap((g, i) => g.map(c => ({ ...c, page: i }))), p.dom).map(c => { const t = p.tiles.get(c.key), w = p.cards[c.key]; return (
          <div key={c.key} data-k={c.key} data-p={c.page} className={w ? 'ap-slot card' : 'ap-slot'} style={{ ['--p' as string]: c.page, ['--x' as string]: c.col, ['--y' as string]: c.row, ['--w' as string]: c.w, ['--h' as string]: c.h, ['animationTimeline' as string]: '--pg' + c.page }}>
            {w ? w.view(c.w > 2) : t && <AppTile t={t} onHold={p.onHold} onTouch={p.onTouch} />}
            {p.editing && <Edit k={c.key} p={p} still={w?.still} name={w?.label ?? t?.label ?? ''} />}
          </div>
        ) })}
      </div>
    </div>
  )
}

/** Tiles of different sizes that say what is going on. Scrolls down like a page. */
export const TILE: Record<string, [number, number]> = { stock: [2, 2], team: [2, 1], money: [2, 1], bookings: [1, 1], loyalty: [1, 1], reports: [2, 1], marketing: [2, 1] }
export const tileSize = (k: string, s: Saved): [number, number] => s.tile[k] ?? TILE[k] ?? [1, 1]
function LiveTile({ t, w, h, p }: { t: Tile; w: number; h: number; p: HomeProps }) {
  const plain = t.tone === 'Phone', big = w > 1 && h > 1
  return (
    <button type="button" className="ap-lt" data-w={w} data-h={h} data-plain={plain || undefined} aria-label={spoken(t)} style={plain ? undefined : { background: 'linear-gradient(160deg,var(--a-' + t.tone + ',' + toneTop(t.tone) + '),var(--b-' + t.tone + ',' + toneColor(t.tone) + ') 85%)', ['--lg' as string]: 'var(--g-' + t.tone + ',#fff)' }} {...useHold(t, p.onHold, p.onTouch)}>
      <span className="ap-ic">{t.img ? <img src={t.img} alt="" draggable={false} /> : <Glyph id={t.icon} tone={t.tone} />}{!!t.badge && w > 1 && <span className="ap-n" aria-hidden="true">{badgeText(t.badge)}</span>}</span>
      {!!t.badge && w === 1 && <span className="ap-n" aria-hidden="true">{badgeText(t.badge)}</span>}
      <span><b>{t.label}</b>{w > 1 && t.line && <em className={big ? 'big' : undefined}>{t.line}</em>}</span>
    </button>
  )
}
export function TilesHome(p: HomeProps) {
  const cells = useMemo(() => pack(p.order.map(key => (p.cards[key] ? { key, w: p.saved.wide.includes(key) ? 4 : 2, h: key === 'w:date' || (key === 'w:ask' && p.saved.design !== 'canopy') ? 1 : 2 } : { key, w: tileSize(key, p.saved)[0], h: tileSize(key, p.saved)[1] })), 90)[0] ?? [], [p.order, p.saved, p.cards])
  useSlide(p.scroller, cells.map(c => c.key + c.w + c.h).join(), p.editing)
  return (
    <div ref={p.scroller} className="ap-tiles" onScroll={p.onScroll}><div>
      {inDom(cells, p.dom).map(c => { const t = p.tiles.get(c.key), w = p.cards[c.key]; return (
        <div key={c.key} data-k={c.key} className={w ? 'ap-slot card' : 'ap-slot'} style={{ gridColumn: c.col + 1 + ' / span ' + c.w, gridRow: c.row + 1 + ' / span ' + c.h }}>
          {w ? w.view(c.w > 2) : t && <LiveTile t={t} w={c.w} h={c.h} p={p} />}
          {p.editing && <Edit k={c.key} p={p} still={w?.still} name={w?.label ?? t?.label ?? ''} />}
        </div>
      ) })}
    </div></div>
  )
}

/** One clean column. What an app has to say sits under its name; push a name to the right for what it can do; slide down the letters for the rest. */
export function ListHome({ head, likely, likelyWhen, every, ...p }: HomeProps & { head: ReactNode; likely: Tile[]; likelyWhen: string; every: Tile[] }) {
  const [letter, setLetter] = useState<string | null>(null), strip = useRef<HTMLDivElement>(null)
  const letters = useMemo(() => [...new Set(every.map(t => (/^[a-z]/i.test(t.label) ? t.label[0].toUpperCase() : '#')))].sort(), [every])
  useSlide(p.scroller, p.order.join(), p.editing)
  const bend = (y: number | null) => strip.current?.querySelectorAll<HTMLElement>('i').forEach(e => { const r = e.offsetTop + e.offsetHeight / 2, d = y === null ? 99 : (r - y) / 34; e.style.transform = y === null ? '' : 'translateX(' + -46 * Math.exp(-d * d) + 'px) scale(' + (1 + 0.7 * Math.exp(-d * d)) + ')' })
  const at = (e: React.PointerEvent) => {
    const all = strip.current!.querySelectorAll<HTMLElement>('i'), y = e.clientY - strip.current!.getBoundingClientRect().top, top = all[0]?.offsetTop ?? 0, size = all[0]?.offsetHeight || 1, l = letters[Math.max(0, Math.min(letters.length - 1, Math.floor((y - top) / size)))]
    bend(y); if (l !== letter) { buzz(4); setLetter(l) }
  }
  const row = (t: Tile, k?: string) => <ListRow key={(k ?? 'x') + t.key} t={t} k={k} p={p} />
  const own = p.dom.filter(k => p.tiles.has(k) && p.order.includes(k)).map(k => p.tiles.get(k)!)
  return (
    <div className="ap-lwrap" data-letter={letter ?? undefined}>
      <div ref={p.scroller} className="ap-list" onScroll={p.onScroll}>
        {letter ? <>
          <h2 className="ap-letter">{letter}</h2>
          {every.filter(t => (/^[a-z]/i.test(t.label) ? t.label[0].toUpperCase() : '#') === letter).map(t => row({ ...t, line: null }))}
          <button type="button" className="ap-back" onClick={() => setLetter(null)}>Back to my apps</button>
        </> : <>
          {head}
          {!p.editing && likely.length > 0 && <div className="ap-likely"><small>{likelyWhen}</small><div>{likely.map(t => <AppTile key={t.key} t={t} onTouch={p.onTouch} />)}</div></div>}
          {own.map(t => <Fragment key={t.key}>{row(t, t.key)}</Fragment>)}
        </>}
      </div>
      <div ref={strip} className="ap-az" role="slider" tabIndex={0} aria-label="Jump to a letter" aria-valuemin={0} aria-valuemax={letters.length - 1} aria-valuenow={Math.max(0, letters.indexOf(letter ?? letters[0]))} aria-valuetext={letter ?? 'My apps'}
        onKeyDown={e => { const i = letters.indexOf(letter ?? ''); if (e.key === 'ArrowDown') setLetter(letters[Math.min(letters.length - 1, i + 1)]); if (e.key === 'ArrowUp') setLetter(i > 0 ? letters[i - 1] : null) }}
        onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); at(e) }} onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e) }} onPointerUp={() => bend(null)} onPointerCancel={() => bend(null)}>
        {letters.map(l => <i key={l} data-on={l === letter || undefined}>{l}</i>)}
      </div>
    </div>
  )
}
function ListRow({ t, k, p }: { t: Tile; k?: string; p: HomeProps }) {
  return (
    <div className="ap-slot row" data-k={k} style={p.editing && k ? { order: p.order.indexOf(k) + 1 } : undefined}>
      <button type="button" className="ap-lr" data-t={t.key} aria-label={spoken(t)} {...useHold(t, p.onHold, p.onTouch)}>
        <span className="ap-ic" data-up={!!t.badge || undefined}><Pic t={t} /></span><span><b>{t.label}</b>{t.line && <small>{t.line}</small>}</span>{!!t.badge && <em aria-hidden="true">{badgeText(t.badge)}</em>}
      </button>
      {p.editing && k && p.canRemove(k) && <button type="button" className="ap-rm" aria-label={'Remove ' + t.label} onClick={() => p.remove(k)}><Minus size={16} strokeWidth={3} aria-hidden="true" /></button>}
    </div>
  )
}
/** A small drawing of each home screen, for the switch in the control panel. */
export function LookPicture({ look }: { look: Look }) {
  return <svg viewBox="0 0 40 56" aria-hidden="true" fill="currentColor">{look === 'grid' ? <><rect x="4" y="5" width="15" height="14" rx="4" /><rect x="21" y="5" width="15" height="14" rx="4" />{[0, 1, 2].flatMap(r => [0, 1, 2, 3].map(c => <rect key={r + '' + c} x={4 + c * 8.5} y={24 + r * 9} width="6.500" height="6.500" rx="2" opacity=".6" />))}</>
    : look === 'list' ? [0, 1, 2, 3, 4].map(r => <g key={r}><rect x="5" y={6 + r * 9.500} width="6.500" height="6.500" rx="2" opacity=".6" /><rect x="14.500" y={7.500 + r * 9.500} width={[17, 13, 19, 11, 15][r]} height="3.500" rx="1.700" /></g>)
      : <><rect x="4" y="5" width="21" height="20" rx="3" /><rect x="27" y="5" width="9" height="9" rx="2.500" opacity=".6" /><rect x="27" y="16" width="9" height="9" rx="2.500" opacity=".6" /><rect x="4" y="27" width="9" height="9" rx="2.500" opacity=".6" /><rect x="15" y="27" width="21" height="9" rx="2.500" opacity=".8" /><rect x="4" y="38" width="32" height="13" rx="3" opacity=".7" /></>}</svg>
}
export const Done = ({ size = 18 }: { size?: number }) => <Check size={size} strokeWidth={2.6} aria-hidden="true" />
