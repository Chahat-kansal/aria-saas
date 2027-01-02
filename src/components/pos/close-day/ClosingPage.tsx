'use client'
/** M34 — the one page at the end of a closing. The same on the till, straight after, and for the owner later. */
import DailyMinute from '@/components/aria/DailyMinute'
import { money, type DayReport } from '@/lib/pos/close-day'

export const INK = '#1a1a16', SOFT = '#55554c', LINE = '#dcdcd2', GREEN = '#2D5240', WARN = '#8a4b00'
/** This page is light on a dark till too, and the till's own rules colour plain text by these names. */
export const LIGHT = { color: INK, '--text-primary': INK, '--text-secondary': INK, '--text-tertiary': SOFT } as React.CSSProperties
/** MS-WATCH (M95b) — the minute says what the day made, so on a till it is there only when the owner or a manager is the one signed in. The server checks the login too. */
const mayHear = () => { try { const u = JSON.parse(localStorage.getItem('aria_pos_user') ?? 'null') as { role?: string } | null; return !u || ['owner', 'admin', 'manager'].includes(String(u.role)) } catch { return false } }
export interface RegisterFigures { status: string; opening_float: number | null; actual_cash_cents: number | null; expected_cash_cents: number | null; variance_cents: number | null }
export default function ClosingPage({ report: r, register, notDone, kept }: { report: DayReport; register?: RegisterFigures | null; notDone?: string[]; /** MS-BOOK — deposits kept that day. null = could not be read. */ kept?: { cents: number; bookings: number } | null }) {
  const look = r.lines.filter(l => l.look).length + (notDone?.length ?? 0), v = register?.variance_cents
  return (
    <div data-own style={{ ...LIGHT, fontSize: 15, lineHeight: 1.5 }}>
      <h1 style={{ color: INK, fontSize: 22, fontWeight: 700, margin: 0 }}>Day closed</h1>
      <p style={{ margin: '4px 0 0', color: SOFT }}>{new Date(r.at).toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}{r.by ? `, by ${r.by}` : ''}{r.with_signal ? '' : ', with no signal'}</p>
      <p style={{ color: INK, margin: '12px 0', fontWeight: 700 }}>{look === 0 ? 'Every step was done.' : look === 1 ? '1 thing to look at.' : `${look} things to look at.`}</p>
      {!r.register_closed && <p style={{ margin: '0 0 12px', color: WARN, fontWeight: 600 }}>The register was left open.</p>}
      {r.register_closed && register && typeof v === 'number' && <p style={{ margin: '0 0 12px' }}>The sales say {money((register.expected_cash_cents ?? 0) / 100)} should be in the drawer. {v === 0 ? 'The cash matched.' : `The cash was ${money(Math.abs(v) / 100)} ${v < 0 ? 'under' : 'over'}.`}</p>}
      {r.register_closed && !register && <p style={{ margin: '0 0 12px', color: SOFT }}>What the sales say should be in the drawer is on this page once the close is saved.</p>}
      <dl style={{ margin: 0 }}>{r.lines.map(l => (
        <div key={l.title} style={{ borderTop: `1px solid ${LINE}`, padding: '10px 0' }}>
          <dt style={{ fontWeight: 700, color: l.look ? WARN : INK }}>{l.title}{l.look ? ': look at this' : ''}</dt>
          <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{l.text}</dd>
        </div>))}</dl>
      {(r.with_signal || register !== undefined) && Date.now() - Date.parse(r.at) < 36 * 3600_000 && mayHear() && <div style={{ borderTop: `1px solid ${LINE}`, padding: '12px 0' }}><DailyMinute light closedAt={r.at} /></div>}
      {kept === null && <p style={{ borderTop: `1px solid ${LINE}`, padding: '10px 0', margin: 0 }}>Kept deposits could not be read just now.</p>}
      {!!kept?.cents && <dl style={{ margin: 0 }}><div style={{ borderTop: `1px solid ${LINE}`, padding: '10px 0' }}><dt style={{ fontWeight: 700 }}>Kept deposits</dt><dd style={{ margin: 0 }}>{money(kept.cents / 100)} from {kept.bookings} {kept.bookings === 1 ? 'booking' : 'bookings'} where the guest did not come or cancelled too late, on this day. It is not in your sales or your drawer.</dd></div></dl>}
      {!!notDone?.length && <div style={{ borderTop: `1px solid ${LINE}`, padding: '10px 0' }}><strong style={{ color: WARN }}>Could not be done when the till came back online</strong>{notDone.map(t => <p key={t} style={{ margin: 0 }}>{t}</p>)}</div>}
    </div>
  )
}
