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
const names = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`)
const left = (p: SuperPay) => p.state === 'late' ? 'Late' : p.business_days_left === 0 ? 'Last day is today' : `${p.business_days_left} business day${p.business_days_left === 1 ? '' : 's'} left`
const colour = (p: SuperPay) => (p.state === 'late' || p.state === 'sent_late' ? C.bad : p.state === 'soon' ? C.warn : p.sent_on ? C.ok : C.muted)

export function SuperDue() {
  const { data: d, error, loading, reload } = useRead<SuperView>('/api/staff/super', { what: 'super' })
  if (loading) return <p role="status" style={{ color: C.muted, fontSize: 15 }}>Adding up super…</p>
  if (!d) return <div style={{ color: C.text }}><p style={{ fontSize: 15 }}>{error ?? 'Super could not be read.'}</p><button type="button" style={btn} onClick={() => void reload()}>Try again</button></div>
  const n = d.next, c = d.coming, a = d.aside
  return (
    <section aria-label="Super" data-testid="super-due" style={{ color: C.text, display: 'grid', gap: 20 }}>
      <div>
        <p style={{ margin: 0, fontSize: 'clamp(26px, 5vw, 38px)', lineHeight: 1.15, fontWeight: 600, letterSpacing: '-0.02em', textWrap: 'balance' }}>
          {n ? n.state === 'late' ? `${money(n.unsent_cents)} in super was due by ${long(n.due)}` : `${money(n.unsent_cents)} in super, due by ${long(n.due)}` : d.pays.length ? 'All super is marked as sent' : 'No super to send yet'}
        </p>
        <p style={{ margin: '8px 0 0', fontSize: 15.5, lineHeight: 1.5, color: C.muted, maxWidth: '62ch' }}>
          {n?.state === 'late' ? 'Send it as soon as you can. The ATO charges for late super, so tell your accountant.'
            : n ? `It has to be in each person’s fund by then. Money can take days to get there, so send it on pay day.${d.owed_cents > n.unsent_cents ? ` ${money(d.owed_cents)} is owed across all pays.` : ''}`
              : d.pays.length ? 'The next amount appears here when you approve a pay run.' : 'When you approve a pay run, the super on it and its last day appear here.'}
        </p>
      </div>
      {d.pays.length > 0 && <ul style={{ listStyle: 'none', margin: 0, padding: 0, background: C.card, border: '1px solid ' + C.line, borderRadius: 14 }}>
        {d.pays.slice(0, 12).map((p, i) => <Pay key={p.run_id + (p.sent_on ?? '') + p.unsent_cents} p={p} first={i === 0} today={d.today} onDone={() => void reload()} />)}
      </ul>}
      {(a.total_cents > 0 || a.unknown.length > 0) && <div data-testid="super-aside" data-cents={a.total_cents}>
        <b style={{ fontSize: 16.5 }}>{a.total_cents > 0 ? `Keep ${money(a.total_cents)} aside for super` : 'What to keep aside is not known yet'}</b>
        <p style={{ margin: '4px 0 0', fontSize: 14.5, color: C.muted, lineHeight: 1.5, maxWidth: '62ch' }}>Super only, up to {long(d.week_to)}. Wages and tax are not in it. The lines that say “about” are estimates: super on pay before tax, before the pay run works out what super counts on.</p>
        <dl style={{ margin: '10px 0 0' }}>
          {a.owed_cents > 0 && <Row k="Approved pays, not marked as sent" v={money(a.owed_cents)} />}
          {a.draft_cents > 0 && <Row k="Pay runs not approved yet" v={money(a.draft_cents)} />}
          {a.worked_cents > 0 && <Row k="Worked, not on a pay run yet" v={'About ' + money(a.worked_cents)} />}
          {a.rostered_cents > 0 && <Row k="Shifts still to come this week" v={'About ' + money(a.rostered_cents)} />}
        </dl>
        {a.unknown.length > 0 && <p style={{ margin: '4px 0 0', fontSize: 14.5, color: C.warn, lineHeight: 1.5 }}>Not counted, because their hours have no pay rate: {names(a.unknown)}. The real amount is higher.</p>}
      </div>}
      {c.rostered.length > 0 && <div>
        <b style={{ fontSize: 16.5 }}>What is coming after that</b>
        <p style={{ margin: '4px 0 0', fontSize: 14.5, color: C.muted, lineHeight: 1.5, maxWidth: '62ch' }}>From the rosters you have published. It is about right, not exact: {c.rate_pct}% of the wages.</p>
        <dl style={{ margin: '10px 0 0' }}>{c.rostered.map(w => <Row key={w.week_start} k={`Rostered, week of ${short(w.week_start)}`} v={w.cents === null ? 'Unknown' : 'About ' + money(w.cents)} />)}</dl>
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
  // M15B — for some people only: everybody still to send is ticked, and unticking somebody leaves them as not sent.
  const waiting = p.who.filter(w => !w.sent_on), [off, setOff] = useState<string[]>([]), chosen = waiting.filter(w => !off.includes(w.key)), some = off.length > 0, part = !p.sent_on && waiting.length < p.who.length
  const save = async (on: string | null, people?: string[]) => { setBusy(true); const r = await saveFetch('/api/staff/super', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ run_id: p.run_id, sent_on: on, ...(people ? { people } : {}) }) }); setBusy(false); if (r.ok) { setOpen(false); onDone() } }
  return (
    <li data-testid="super-pay" data-state={p.state} style={{ padding: 16, borderTop: first ? 'none' : '1px solid ' + C.line }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 20px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0, flex: '1 1 260px' }}>
          <b style={{ fontSize: 17 }}>{money(p.cents)}</b> <span style={{ fontSize: 15, color: C.muted }}>for {p.people} {p.people === 1 ? 'person' : 'people'}, {short(p.period_start)} to {short(p.period_end)}</span>
          <p style={{ margin: '4px 0 0', fontSize: 15, lineHeight: 1.5 }}>{p.sent_on ? <>Sent {formatAuDate(p.sent_on)}. <span style={{ color: colour(p) }}>{p.state === 'sent_late' ? `That was after its last day, ${short(p.due)}.` : `It had until ${short(p.due)} to arrive.`}</span></> : <>{part ? `${money(p.unsent_cents)} still to send, for ${names(waiting.map(w => w.name))}. ` : ''}Due by {short(p.due)}. <b style={{ color: colour(p), fontWeight: 600 }}>{left(p)}</b></>}</p>
          {p.no_fund.length > 0 && <p data-testid="super-no-fund" style={{ margin: '4px 0 0', fontSize: 14.5, color: C.warn, lineHeight: 1.5 }}>No super fund on file for {names(p.no_fund)}. Add it on their profile.</p>}
          {!p.paid_marked && !p.sent_on && <p style={{ margin: '4px 0 0', fontSize: 14, color: C.muted, lineHeight: 1.5 }}>Counted from the day you approved this pay ({short(p.pay_day)}). If the wages went on another day, mark that on the pay run.</p>}
          {!p.sent_on && p.holidays_unknown && <p style={{ margin: '4px 0 0', fontSize: 14, color: C.muted, lineHeight: 1.5 }}>Some public holidays in those days are not published yet, so the real last day may be later, never earlier.</p>}
          {!p.sent_on && p.later.map((l, i) => <p key={l.name + i} style={{ margin: '4px 0 0', fontSize: 14, color: C.muted, lineHeight: 1.5 }}>{l.name} is new, so their {money(l.cents)} has until {short(l.due)}.</p>)}
        </div>
        {!open && <button type="button" style={btn} onClick={() => setOpen(true)}>{p.sent_on ? 'Change' : 'I’ve sent it'}</button>}
      </div>
      {open && <div style={{ marginTop: 12 }}>
        {!p.sent_on && waiting.length > 1 && <fieldset style={{ border: 'none', margin: '0 0 10px', padding: 0 }}><legend style={{ padding: 0, fontSize: 14.5 }}>Whose super have you sent?</legend>
          {waiting.map(w => <label key={w.key} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15 }}><input type="checkbox" checked={!off.includes(w.key)} onChange={e => setOff(e.target.checked ? off.filter(k => k !== w.key) : [...off, w.key])} style={{ width: 22, height: 22, flex: 'none' }} />{w.name}, {money(w.cents)}{w.fund ? `, ${w.fund}` : ' (no fund on file)'}</label>)}
        </fieldset>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label style={{ fontSize: 14.5 }}>Day you sent it<input type="date" value={day} max={today} onChange={e => setDay(e.target.value)} style={{ ...btn, display: 'block', marginTop: 4, fontSize: 16, background: 'var(--team-field, transparent)' }} /></label>
          <button type="button" disabled={busy || !day || (!p.sent_on && !chosen.length)} style={{ ...btn, background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', border: 'none', fontWeight: 600 }} onClick={() => void save(day, some ? chosen.map(w => w.key) : undefined)}>{busy ? 'Saving…' : 'Save'}</button>
          {p.sent_on && <button type="button" disabled={busy} style={btn} onClick={() => void save(null)}>Not sent after all</button>}
          <button type="button" style={btn} onClick={() => { setOpen(false); setOff([]) }}>Cancel</button>
        </div>
        {p.who.filter(w => w.sent_on).length > 0 && p.who.length > 1 && <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>{p.who.filter(w => w.sent_on).map(w => <li key={w.key} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid ' + C.line, fontSize: 15 }}><span>{w.name}, {money(w.cents)}. Sent {formatAuDate(w.sent_on!)}{w.sent_on! > w.due ? `, after ${short(w.due)}` : ''}</span><button type="button" disabled={busy} style={btn} aria-label={`${w.name}: not sent after all`} onClick={() => void save(null, [w.key])}>Not sent</button></li>)}</ul>}
      </div>}
    </li>
  )
}
