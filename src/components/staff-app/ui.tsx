'use client'
/**
 * The staff app's shared pieces. TEAM-8: they wear the same white Board look as the manager's Team pages, from the same colours (lib/staff/schedule-look.ts).
 * Use these; do not add a second set. Buttons are 48px: this is used one-handed, mid-shift.
 *
 *   T            the colours, by what they are for          fs(14)       a text size that grows with the phone's own text size. Never below 14.
 *   PageTop      the one page heading, with a line under it  Title        a heading inside a page, with something on its right
 *   Card  Rows   a white card; a card that holds rows        Row          one line: words, a second line, something on the right; a link or a button when it does something
 *   ShiftBar     a shift, drawn as on the roster             DayStrip     days across: work, leave, can't work or off, each by shape AND word
 *   Btn          main, soft, plain, warn                     LinkBtn      the same, going somewhere
 *   Note         good, warn, bad                             Failed       "could not load", with Try again. A failed read is never drawn as nothing
 *   Empty        really nothing, in words                    Skeleton     while it loads
 *   useLoad      reads an address: loading, ok or failed     send         one write, one sentence back when it fails, back within 12 seconds
 *   useWords     the words in this phone's language (words.tsx; the words themselves are in lib/staff/portal-words.ts)
 *   Own          a name, a place or somebody's own words inside a sentence: never translated
 *   Sheet  Label  Group  FIELD                               the form pieces: every box sits in a Label
 */
import Link from 'next/link'
import { Children, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { dollars } from '@/lib/staff/dollars'
import { hatchOf, LOOKS } from '@/lib/staff/schedule-look'
import { timedFetch } from '@/lib/staff/timed-fetch'
import { LoadError, loadJson } from '@/lib/ui/load-json'
import { useWords } from './words'

const B = LOOKS.board
export const T = {
  bg: B.paper, card: B.card, up: B.up, ink: B.text, muted: B.muted, line: B.line, /** The edge of a button or a box to type in. */ rim: B.rim, sage: '#7FB897', deep: B.accent, /** A quiet green ground. */ tint: B.free, amber: B.warnInk, amberTint: B.leave, red: B.over, redTint: B.badSoft,
  /** A shift, white words on it. */ shift: B.shift, leave: B.leave, leaveInk: B.leaveInk, /** Can't work. */ hatch: hatchOf(B),
  shadow: '0 1px 2px rgba(28,38,32,.05)', /** One typeface: headings are the page's own, only bigger. */ display: 'inherit',
} as const
/** Text sizes are said in the pixels they are at the usual setting, and grow when the phone's text is set bigger. */
export const fs = (px: number): string => px / 16 + 'rem'

/** Shift times are the venue's own clock with no zone: read the parts, never let the phone convert them. */
export const hm = (naive: string) => naive.slice(11, 16)
const asDate = (naive: string) => new Date(naive.slice(0, 10) + 'T12:00:00Z')
export const dayWords = (naive: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => asDate(naive).toLocaleDateString('en-AU', { ...o, timeZone: 'UTC' })
export function whenWords(naive: string, today: string): string {
  const d = Math.round((asDate(naive).getTime() - asDate(today).getTime()) / 86_400_000)
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : dayWords(naive, { weekday: 'long', day: 'numeric', month: 'short' })
}
/** The day an instant fell on for the person looking. Cutting the date off a UTC time shows yesterday until mid-morning here. */
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
export const money = dollars
export const hoursWords = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}` }

/** Nobody stands holding a phone for longer than this. */
const WAIT = 12_000
/** One call, one sentence back when it fails. Never throws, and always answers (timed-fetch.ts), so a button comes back when the signal goes. */
export async function send(url: string, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown, /** Only to wait longer or shorter than timed-fetch.ts does by itself. */ waitMs?: number): Promise<{ ok: boolean; error: string; data: Record<string, unknown> }> {
  try {
    const form = body instanceof FormData
    const r = await timedFetch(url, { method, ...(body === undefined ? {} : form ? { body: body as FormData } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }, waitMs)
    const d = await r.json().catch(() => ({})) as Record<string, unknown>
    if (r.ok) return { ok: true, error: '', data: d }
    if (r.status === 401) return { ok: false, error: 'You have been signed out. Sign in and try again.', data: d }
    return { ok: false, error: r.status < 500 && typeof d.error === 'string' ? d.error : 'That did not save. Please try again.', data: d }
  } catch { return { ok: false, error: 'No connection. Check your signal and try again.', data: {} } }
}

/**
 * Read an address. "failed" is its own state: a page must not draw a failed read as an empty list. What was read before stays on screen when a later
 * read fails, and `stale` says so. A null address reads nothing.
 */
export function useLoad<D>(url: string | null): { state: 'loading' | 'ok' | 'failed' | 'denied'; data: D | null; stale: boolean; reload: () => Promise<void>; set: (d: D) => void } {
  const [x, setX] = useState<{ state: 'loading' | 'ok' | 'failed' | 'denied'; data: D | null; stale: boolean }>({ state: 'loading', data: null, stale: false }), turn = useRef(0)
  const reload = useCallback(async () => {
    if (!url) return
    const mine = ++turn.current; setX(v => (v.data ? v : { ...v, state: 'loading' }))
    try {
      const r = await timedFetch(url, {}, WAIT)
      if (r.status === 401 || r.status === 403) { if (mine === turn.current) setX({ state: 'denied', data: null, stale: false }); return }
      if (!r.ok) throw new Error()
      const data = await r.json() as D; if (mine === turn.current) setX({ state: 'ok', data, stale: false })
    } catch { if (mine === turn.current) setX(v => (v.data ? { ...v, stale: true } : { state: 'failed', data: null, stale: false })) }
  }, [url])
  useEffect(() => { void reload() }, [reload])
  const set = useCallback((data: D) => { turn.current++; setX({ state: 'ok', data, stale: false }) }, [])
  return { ...x, reload, set }
}

/** Words that are not the app's own: a name, a place, a job, what somebody typed. They are never put into another language, and run the way they are written. */
export const Own = ({ children }: { children: ReactNode }) => <bdi translate="no">{children}</bdi>

export function Card({ children, accent, style }: { children: ReactNode; accent?: string; style?: CSSProperties }) {
  // Its own ink: words with no colour of their own would take the dark dashboard's pale grey and vanish on white.
  return <section style={{ background: T.card, color: T.ink, borderRadius: 14, boxShadow: T.shadow, border: '1px solid ' + T.line, ...(accent ? { borderLeft: '4px solid ' + accent } : {}), padding: 16, ...style }}>{children}</section>
}
export function Title({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, margin: '24px 4px 10px' }}><h2 style={{ fontSize: fs(16), fontWeight: 700, color: T.ink, margin: 0 }}>{children}</h2>{right}</div>
}
/** A card that holds rows. */
export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return <Card style={{ padding: 0, overflow: 'hidden' }}><div {...(label ? { role: 'group', 'aria-label': label } : {})}>{Children.toArray(children).map((c, i) => <div key={i} style={i ? { borderTop: '1px solid ' + T.line } : undefined}>{c}</div>)}</div></Card>
}
/** One line in a Rows. `href` or `onClick` makes the whole line the target. `mark` is a dot or a face before the words. */
export function Row({ title, sub, right, mark, href, onClick, strong, ...rest }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; mark?: ReactNode; href?: string; onClick?: () => void; /** New or unread. */ strong?: boolean } & { [data: `data-${string}`]: string | number | undefined }) {
  const go = !!(href || onClick), look: CSSProperties = { display: 'flex', width: '100%', boxSizing: 'border-box', alignItems: 'center', gap: 12, minHeight: 60, padding: '10px 16px', background: 'none', border: 'none', textAlign: 'start', textDecoration: 'none', fontFamily: 'inherit', color: T.ink, cursor: go ? 'pointer' : undefined }
  const inside = <>{mark}<span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: fs(16), fontWeight: strong ? 700 : 600, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{title}</span>{sub != null && <span style={{ display: 'block', fontSize: fs(14.5), color: T.muted, lineHeight: 1.45, marginTop: 2, overflowWrap: 'anywhere' }}>{sub}</span>}</span>{right != null && <span style={{ flexShrink: 0, fontSize: fs(14.5), color: T.muted }}>{right}</span>}{go && right == null && <span aria-hidden="true" className="staff-chevron" style={{ color: T.muted, fontSize: fs(20) }}>›</span>}</>
  return href ? <Link href={href} onClick={onClick} style={look} {...rest}>{inside}</Link> : onClick ? <button type="button" onClick={onClick} style={look} {...rest}>{inside}</button> : <div style={look} {...rest}>{inside}</div>
}

/** A shift as the roster draws it: solid green, white words, the area's stripe at its start. `off` is one that cannot be worked or was taken away: an outline, and its word. */
export function ShiftBar({ start, end, area, stripe, off, children }: { /** The venue's own clock, no zone: 2026-12-26T09:00:00. */ start: string; end: string; area?: string | null; stripe?: string | null; off?: string | null; children?: ReactNode }) {
  const { times } = useWords()
  return <div data-shift-bar={off ? 'off' : 'on'} style={{ position: 'relative', overflow: 'hidden', borderRadius: 10, minHeight: 48, boxSizing: 'border-box', padding: '9px 14px', paddingInlineStart: 18, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 12px', background: off ? T.card : T.shift, color: off ? T.ink : '#fff', border: off ? '1.5px dashed ' + B.warn : '1px solid ' + T.shift }}>
    {stripe && <span aria-hidden="true" style={{ position: 'absolute', insetInlineStart: 0, top: 0, bottom: 0, width: 5, background: stripe }} />}
    <b dir="ltr" style={{ fontSize: fs(17), fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{times(start, end)}</b>
    {area && <span style={{ fontSize: fs(15) }}><Own>{area}</Own></span>}{off && <span style={{ fontSize: fs(14.5), fontWeight: 600, color: T.amber }}>{off}</span>}{children}
  </div>
}

export type DayKind = 'work' | 'leave' | 'cant' | 'off'
/** `word` is the word under the date ("Work", "Leave", "Can't", "Off", or a start time). It is always shown: the shape is never the only sign. */
export interface StripDay { date: string; kind: DayKind; word: string; /** A second line under the word: when work finishes. */ sub?: string; /** Not settled: leave still waiting for a yes, or a roster not out yet. An outline of its own, and its word. */ open?: 'asked' | 'not_out'; /** Belongs to the month before or after. */ dim?: boolean; /** The whole story for a screen reader: "Tuesday 6 January, 9 am to 5 pm". */ say?: string }
const SHAPE: Record<DayKind, CSSProperties> = {
  work: { background: T.shift, color: '#fff', border: '1.5px solid ' + T.shift }, leave: { background: T.leave, color: T.leaveInk, border: '1.5px solid ' + T.leave, borderRadius: 16 },
  cant: { background: T.hatch, color: T.ink, border: '1.5px solid ' + B.offA }, off: { background: 'transparent', color: T.muted, border: '1.5px dashed ' + T.rim },
}
const OPEN: Record<NonNullable<StripDay['open']>, CSSProperties> = { asked: { background: 'transparent', color: T.leaveInk, border: '2px dotted ' + T.leaveInk, borderRadius: 16 }, not_out: { background: 'transparent', color: T.muted, border: 'none' } }
/** Seven across on a phone; fewer to a line when the text is set bigger, so a word is never cut. */
export function DayStrip({ days, today, picked, onPick, label = 'Days' }: { days: StripDay[]; today?: string; picked?: string | null; onPick?: (date: string) => void; label?: string }) {
  const { day } = useWords()
  return <div role="group" aria-label={label} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(2.75rem, 1fr))', gap: 4 }}>
    {days.map(d => { const words = <><span style={{ display: 'block', fontSize: fs(14), color: T.muted }}>{day(d.date, { weekday: 'short' })}</span><span style={{ display: 'block', fontSize: fs(15), fontWeight: d.date === today ? 800 : 500, color: d.dim ? T.muted : T.ink, textDecoration: d.date === today ? 'underline' : undefined, textUnderlineOffset: 3 }}>{Number(d.date.slice(8, 10))}</span><span data-kind={d.kind} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 38, marginTop: 3, borderRadius: 6, fontSize: fs(14), fontWeight: 600, lineHeight: 1.15, letterSpacing: -.2, fontVariantNumeric: 'tabular-nums', ...SHAPE[d.kind], ...(d.open ? OPEN[d.open] : {}) }}><span>{d.word}</span>{d.sub && <span>{d.sub}</span>}</span></>
      const look: CSSProperties = { minWidth: 0, minHeight: 44, padding: '4px 0', border: 'none', borderRadius: 10, background: picked === d.date ? T.up : 'none', boxShadow: picked === d.date ? 'inset 0 0 0 2px ' + T.ink : undefined, textAlign: 'center', fontFamily: 'inherit' }, say = d.say ?? `${day(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${d.word}`
      return onPick ? <button key={d.date} type="button" data-testid="day-cell" data-day={d.date} data-kind={d.kind} data-open={d.open} data-date={d.date} aria-label={say} aria-pressed={picked === d.date} aria-current={d.date === today ? 'date' : undefined} onClick={() => onPick(d.date)} style={{ ...look, cursor: 'pointer' }}>{words}</button> : <div key={d.date} data-date={d.date} role="img" aria-label={say} style={look}>{words}</div> })}
  </div>
}
type Kind = 'main' | 'soft' | 'plain' | 'warn'
const look: Record<Kind, CSSProperties> = {
  main: { background: T.deep, color: '#fff', border: '1px solid ' + T.deep }, soft: { background: T.tint, color: T.deep, border: '1px solid ' + T.tint },
  plain: { background: '#fff', color: T.ink, border: '1px solid ' + T.rim }, warn: { background: '#fff', color: T.red, border: '1px solid ' + T.red },
}
const press = (kind: Kind, off?: boolean): CSSProperties => ({ minHeight: 48, flexShrink: 0, maxWidth: '100%', borderRadius: 10, padding: '0 16px', fontSize: fs(15), fontWeight: 600, fontFamily: 'inherit', cursor: off ? 'default' : 'pointer', opacity: off ? 0.55 : 1, ...look[kind] })
/** The words of a button stay on one line, unless the text is set so big that they cannot. */
export function Btn({ kind = 'main', busy, children, style, ...p }: { kind?: Kind; busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { w } = useWords()
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} style={{ ...press(kind, p.disabled || busy), ...style }}>{busy ? w('Saving…') : children}</button>
}
export function LinkBtn({ kind = 'main', href, children, style }: { kind?: Kind; href: string; children: ReactNode; style?: CSSProperties }) {
  return <Link href={href} style={{ ...press(kind), display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', textAlign: 'center', textDecoration: 'none', ...style }}>{children}</Link>
}
export function Note({ tone = 'bad', children }: { tone?: 'bad' | 'good' | 'warn'; children: ReactNode }) {
  const { known } = useWords(), c = tone === 'bad' ? [T.redTint, T.red] : tone === 'warn' ? [T.amberTint, T.amber] : [T.tint, T.deep]
  return <p role={tone === 'bad' ? 'alert' : 'status'} data-testid={tone === 'bad' ? 'save-failed' : undefined} style={{ margin: '10px 0 0', background: c[0], color: c[1], borderRadius: 10, padding: '10px 13px', fontSize: fs(14.5), lineHeight: 1.45 }}>{typeof children === 'string' ? known(children) : children}</p>
}
/** A read that failed. `what` starts "could not be loaded", in the language already: w('Your shifts'). */
export function Failed({ what, onTry, children }: { what: string; onTry: () => void; children?: ReactNode }) {
  const { w } = useWords()
  return <Card><div data-testid="load-failed" data-load-failed role="alert"><p style={{ margin: 0, fontSize: fs(16), fontWeight: 600, color: T.ink }}>{w('{what} could not be loaded.', { what })}</p><p style={{ margin: '4px 0 12px', fontSize: fs(14.5), color: T.muted, lineHeight: 1.45 }}>{children ?? w('Check your signal. Nothing has been lost.')}</p><Btn data-testid="try-again" style={{ width: '100%' }} onClick={onTry}>{w('Try again')}</Btn></div></Card>
}
/** Read, and there really is nothing. */
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <Card><p style={{ margin: 0, fontSize: fs(16), fontWeight: 600, color: T.ink }}>{title}</p>{children && <div style={{ margin: '4px 0 0', fontSize: fs(14.5), color: T.muted, lineHeight: 1.45 }}>{children}</div>}</Card>
}
/** One grey block for each height. */
export function Skeleton({ blocks = [72, 150, 150] }: { blocks?: number[] }) {
  const { w } = useWords()
  return <div aria-busy="true" aria-label={w('Loading')} role="status" className="animate-pulse">{blocks.map((h, i) => <div key={i} style={{ height: h, borderRadius: 14, background: T.up, marginBottom: 12 }} />)}</div>
}
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { w } = useWords()
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', key)
    const was = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = was }
  }, [onClose])
  return (
    <div className="team-sheet" onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(20,32,26,.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: T.card, color: T.ink, width: '100%', maxWidth: 560, maxHeight: '88vh', overflowY: 'auto', borderRadius: '18px 18px 0 0', padding: '18px 18px calc(22px + env(safe-area-inset-bottom))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <h2 style={{ fontSize: fs(20), fontWeight: 700, color: T.ink, margin: 0 }}>{title}</h2>
          <button type="button" onClick={onClose} aria-label={w('Close')} style={{ width: 44, height: 44, borderRadius: 22, border: 'none', background: T.up, color: T.ink, fontSize: 18, cursor: 'pointer', flexShrink: 0 }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}
export const FIELD: CSSProperties = { width: '100%', minHeight: 48, borderRadius: 10, border: '1px solid ' + T.rim, padding: '10px 13px', fontSize: fs(16), color: T.ink, background: '#fff', fontFamily: 'inherit', boxSizing: 'border-box' }
export function Label({ text, children }: { text: string; children: ReactNode }) {
  return <label style={{ display: 'block', fontSize: fs(14.5), color: T.ink, fontWeight: 500, marginTop: 14 }}><span style={{ display: 'block', marginBottom: 6 }}>{text}</span>{children}</label>
}

/** A set of buttons under one question. Not a <label>: that would rename every button inside it. */
export function Group({ text, children }: { text: string; children: ReactNode }) {
  return <div role="group" aria-label={text} style={{ fontSize: fs(14.5), color: T.ink, fontWeight: 500, marginTop: 14 }}><span style={{ display: 'block', marginBottom: 6 }}>{text}</span>{children}</div>
}

export function PageTop({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return <header style={{ marginBottom: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}><div style={{ flex: '1 1 12rem', minWidth: 0 }}><h1 data-testid="page-title" style={{ fontFamily: T.display, fontSize: fs(24), fontWeight: 700, color: T.ink, margin: 0, lineHeight: 1.2 }}>{title}</h1>{sub && <p style={{ fontSize: fs(14.5), color: T.muted, margin: '4px 0 0', lineHeight: 1.45 }}>{sub}</p>}</div>{right}</header>
}
