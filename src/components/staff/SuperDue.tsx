'use client'
/** M15 — super for each pay: how much, the last day it can reach the funds, and what is building up behind it. Used on Payroll and on the BAS page. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate } from '@/lib/date-au'
import type { SuperPay } from '@/lib/staff/super-due'
import type { SuperView } from '@/lib/staff/super-due-load'

const C = { card: 'var(--bg-surface)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))', warn: 'var(--team-warn, #D9822B)', bad: 'var(--team-bad, #E5645F)', ok: 'var(--team-ok, #7FB897)' }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: 'transparent', color: C.text, fontSize: 14.5, fontFamily: 'inherit', cursor: 'pointer' }
const money = (c: number) => '$' + ((Number(c) || 0) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const long = (ymd: string) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const short = (ymd: string) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const left = (p: SuperPay) => p.state === 'late' ? 'Late' : p.business_days_left === 0 ? 'Last day is today' : `${p.business_days_left} business day${p.business_days_left === 1 ? '' : 's'} left`
const colour = (p: SuperPay) => (p.state === 'late' || p.state === 'sent_late' ? C.bad : p.state === 'soon' ? C.warn : p.sent_on ? C.ok : C.muted)

export function SuperDue() {
  const { data: d, error, loading, reload } = useRead<SuperView>('/api/staff/super', { what: 'super' })
  if (loading) return <p role="status" style={{ color: C.muted, fontSize: 15 }}>Adding up super…</p>
  if (!d) return <div style={{ color: C.text }}><p style={{ fontSize: 15 }}>{error ?? 'Super could not be read.'}</p><button type="button" style={btn} onClick={() => void reload()}>Try again</button></div>
  const n = d.next, c = d.coming, hasComing = c.building_hours > 0 || c.rostered.length > 0
  return (
    <section aria-label="Super" data-testid="super-due" style={{ color: C.text, display: 'grid', gap: 20 }}>
      <div>
        <p style={{ margin: 0, fontSize: 'clamp(26px, 5vw, 38px)', lineHeight: 1.15, fontWeight: 600, letterSpacing: '-0.02em', textWrap: 'balance' }}>
          {n ? n.state === 'late' ? `${money(n.cents)} in super was due by ${long(n.due)}` : `${money(n.cents)} in super, due by ${long(n.due)}` : d.pays.length ? 'All super is marked as sent' : 'No super to send yet'}
        </p>
        <p style={{ margin: '8px 0 0', fontSize: 15.5, lineHeight: 1.5, color: C.muted, maxWidth: '62ch' }}>
          {n?.state === 'late' ? 'Send it as soon as you can. The ATO charges for late super, so tell your accountant.'
            : n ? `It has to be in each person’s fund by then. Money can take days to get there, so send it on pay day.${d.owed_cents > n.cents ? ` ${money(d.owed_cents)} is owed across all pays.` : ''}`
              : d.pays.length ? 'The next amount appears here when you approve a pay run.' : 'When you approve a pay run, the super on it and its last day appear here.'}
        </p>
      </div>
      {d.pays.length > 0 && <ul style={{ listStyle: 'none', margin: 0, padding: 0, background: C.card, border: '1px solid ' + C.line, borderRadius: 14 }}>
        {d.pays.slice(0, 12).map((p, i) => <Pay key={p.run_id + (p.sent_on ?? '')} p={p} first={i === 0} today={d.today} onDone={() => void reload()} />)}
      </ul>}
      {hasComing && <div>
        <b style={{ fontSize: 16.5 }}>What is coming</b>
        <p style={{ margin: '4px 0 0', fontSize: 14.5, color: C.muted, lineHeight: 1.5, maxWidth: '62ch' }}>Keep this much aside. It is about right, not exact: {c.rate_pct}% of the wages, before the pay run works out what super counts on.</p>
        <dl style={{ margin: '10px 0 0' }}>
          {c.building_hours > 0 && <Row k={`Worked and not paid yet (${c.building_hours} hours)`} v={c.building_cents === null ? 'Unknown' : 'About ' + money(c.building_cents)} note={c.unpriced_hours > 0 ? `${c.unpriced_hours} hours have no pay rate on file, so they are not in this figure.` : undefined} />}
          {c.rostered.map(w => <Row key={w.week_start} k={`Rostered, week of ${short(w.week_start)}`} v={w.cents === null ? 'Unknown' : 'About ' + money(w.cents)} />)}
        </dl>
      </div>}
      <p style={{ margin: 0, fontSize: 14, color: C.muted, lineHeight: 1.5, maxWidth: '70ch' }}>Super has to reach the fund within 7 business days of pay day. Weekends don’t count, and neither does a public holiday that covers a whole state, even if it isn’t yours. A new person’s first super has 20. <a href={d.source} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Read on ato.gov.au</a> on {formatAuDate(d.read_on)}. Aria doesn’t send super.</p>
    </section>
  )
}
function Row({ k, v, note }: { k: string; v: string; note?: string }) {
  return <div style={{ borderTop: '1px solid ' + C.line, padding: '12px 0' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, fontSize: 15.5 }}><dt>{k}</dt><dd style={{ margin: 0, fontWeight: 600, whiteSpace: 'nowrap' }}>{v}</dd></div>{note && <p style={{ margin: '4px 0 0', fontSize: 14, color: C.muted }}>{note}</p>}</div>
}
function Pay({ p, first, today, onDone }: { p: SuperPay; first: boolean; today: string; onDone: () => void }) {
  const [open, setOpen] = useState(false), [day, setDay] = useState(p.sent_on ?? today), [busy, setBusy] = useState(false)
  const save = async (on: string | null) => { setBusy(true); const r = await saveFetch('/api/staff/super', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ run_id: p.run_id, sent_on: on }) }); setBusy(false); if (r.ok) { setOpen(false); onDone() } }
  return (
    <li data-testid="super-pay" data-state={p.state} style={{ padding: 16, borderTop: first ? 'none' : '1px solid ' + C.line }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 20px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0, flex: '1 1 260px' }}>
          <b style={{ fontSize: 17 }}>{money(p.cents)}</b> <span style={{ fontSize: 15, color: C.muted }}>for {p.people} {p.people === 1 ? 'person' : 'people'}, {short(p.period_start)} to {short(p.period_end)}</span>
          <p style={{ margin: '4px 0 0', fontSize: 15, lineHeight: 1.5 }}>{p.sent_on ? <>Sent {formatAuDate(p.sent_on)}. <span style={{ color: colour(p) }}>{p.state === 'sent_late' ? `That was after its last day, ${short(p.due)}.` : `It had until ${short(p.due)} to arrive.`}</span></> : <>Due by {short(p.due)}. <b style={{ color: colour(p), fontWeight: 600 }}>{left(p)}</b></>}</p>
          {!p.paid_marked && !p.sent_on && <p style={{ margin: '4px 0 0', fontSize: 14, color: C.muted, lineHeight: 1.5 }}>Counted from the day you approved this pay ({short(p.pay_day)}). If the wages went on another day, mark that on the pay run.</p>}
          {!p.sent_on && p.later.map(l => <p key={l.name} style={{ margin: '4px 0 0', fontSize: 14, color: C.muted, lineHeight: 1.5 }}>{l.name} is new, so their {money(l.cents)} has until {short(l.due)}.</p>)}
        </div>
        {!open && <button type="button" style={btn} onClick={() => setOpen(true)}>{p.sent_on ? 'Change' : 'I’ve sent it'}</button>}
      </div>
      {open && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end', marginTop: 12 }}>
        <label style={{ fontSize: 14.5 }}>Day you sent it<input type="date" value={day} max={today} onChange={e => setDay(e.target.value)} style={{ ...btn, display: 'block', marginTop: 4, fontSize: 16, background: 'var(--team-field, transparent)' }} /></label>
        <button type="button" disabled={busy || !day} style={{ ...btn, background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', border: 'none', fontWeight: 600 }} onClick={() => void save(day)}>{busy ? 'Saving…' : 'Save'}</button>
        {p.sent_on && <button type="button" disabled={busy} style={btn} onClick={() => void save(null)}>Not sent after all</button>}
        <button type="button" style={btn} onClick={() => setOpen(false)}>Cancel</button>
      </div>}
    </li>
  )
}
