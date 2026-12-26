'use client'
/**
 * M15 PAYDAY-SUPER — super on one pay run (who, whose fund, by when, marked as sent or not), and on the payroll page every run with what to keep
 * aside before the next pay. Aria pays nobody and lodges nothing: these are dates, sums, and a tick somebody puts there themselves.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate } from '@/lib/date-au'
import type { SuperPerson, SuperRun } from '@/lib/staff/pay-super'
import type { SuperBoard } from '@/lib/staff/pay-super-load'

const C = { card: 'var(--bg-surface, #fff)', text: 'var(--text-primary, #1F2A24)', muted: 'var(--text-secondary, #5B675F)', line: 'var(--divider, rgba(127,127,127,.2))', red: 'var(--team-bad, #B3261E)', amber: 'var(--team-warn, #8A5A00)', ok: 'var(--team-ok, #1F6B45)' }
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: 'transparent', color: C.text, fontSize: 14.5, fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'none' }
const money = (c: number) => '$' + ((Number(c) || 0) / 100).toFixed(2)
const names = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`)
const tone = (s: SuperRun['state'] | SuperPerson['state']) => (s === 'late' || s === 'sent_late' ? C.red : s === 'soon' ? C.amber : s === 'sent' ? C.ok : C.text)

/** The one sentence about a run's super. Used on both pages. */
export function superWords(r: SuperRun): string {
  const n = r.people.filter(p => !p.sent_on).length, some = n && n < r.people.length ? ` for ${n} of ${r.people.length} people` : ''
  if (r.state === 'nothing') return 'No super on this pay run.'
  if (r.state === 'sent') return `All ${money(r.total_cents)} is marked as sent${r.people.some(p => p.state === 'sent_late') ? ', some of it after the date' : ''}.`
  if (!r.due) return r.note ?? 'Aria cannot say when this super is due.'
  if (r.state === 'late') return `${money(r.unsent_cents)}${some} is not marked as sent, and the date has passed. The funds had to have it by ${formatAuDate(r.due)}.`
  return `${money(r.unsent_cents)}${some} has to be in the funds by ${formatAuDate(r.due)}.`
}

export function SuperOnRun({ runId, run, source, lateSource, readOn, onDone }: { runId: string; run: SuperRun; source: string; lateSource: string; readOn: string; onDone: () => void }) {
  const [open, setOpen] = useState(false), [day, setDay] = useState(new Date().toLocaleDateString('en-CA')), [busy, setBusy] = useState(false), [pick, setPick] = useState<string[] | null>(null)
  const left = run.people.filter(p => !p.sent_on), chosen = pick ?? left.filter(p => p.fund).map(p => p.key)
  const send = async (on: string | null, people: string[]) => { setBusy(true); const r = await saveFetch(`/api/staff/payroll/${runId}/super-sent`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on, people }) }); setBusy(false); if (r.ok) { setOpen(false); setPick(null); onDone() } }
  const longer = run.people.filter(p => p.longer)
  return <div data-testid="run-super" data-state={run.state} data-due={run.due ?? ''} data-unsent={run.unsent_cents} style={{ fontSize: 14.5, lineHeight: 1.5 }}>
    <p role={run.state === 'late' ? 'alert' : undefined} style={{ margin: '4px 0 0', color: tone(run.state), fontWeight: run.state === 'late' || run.state === 'soon' ? 600 : 400 }}>{superWords(run)}</p>
    {run.state === 'late' && <p style={{ margin: '4px 0 0' }}>If you have already sent it, mark it below. If you have not, pay the funds as soon as you can: the ATO says that lowers what you may owe it for paying late. <a href={lateSource} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>What happens when super is late</a>.</p>}
    {run.due && <p style={{ margin: '4px 0 0', color: C.muted }}>Counted from {formatAuDate(run.pay_day)}, {run.pay_day_sure ? 'the day you marked this run as paid' : 'the day it was approved, because the run is not marked as paid yet. If wages went out on another day, mark that day above and this date moves with it'}. The fund has to have the money by then, so send it a few days earlier.{run.holidays_unknown ? ' Some public holidays in those days are not published yet, so the real date may be later, never earlier.' : ''}</p>}
    {run.people.length > 0 && <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>{run.people.map(p => <li key={p.key} data-testid="super-person" data-state={p.state} data-due={p.due ?? ''} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderTop: '1px solid ' + C.line }}>
      <span style={{ flex: '1 1 200px', minWidth: 0 }}><b>{p.name}</b>, {money(p.cents)}<span style={{ display: 'block', color: p.fund ? C.muted : C.amber }}>{p.fund ?? 'No super fund recorded. Add it on their profile.'}</span></span>
      <span style={{ color: tone(p.state) }}>{p.sent_on ? `Marked as sent on ${formatAuDate(p.sent_on)}${p.state === 'sent_late' ? `, after ${formatAuDate(p.due!)}` : ''}` : p.due ? `${p.state === 'late' ? 'Was due' : 'By'} ${formatAuDate(p.due)}` : 'Date unknown'}</span>
      {p.sent_on && <button type="button" disabled={busy} style={btn} onClick={() => void send(null, [p.key])} aria-label={`Take the mark off for ${p.name}`}>Not sent</button>}
    </li>)}</ul>}
    {longer.length > 0 && <p style={{ margin: '6px 0 0', color: C.muted }}>{names(longer.map(p => p.name))} started in this pay or a recent one, so the first payment to {longer.length > 1 ? 'their funds has' : 'their fund has'} 20 business days instead of 7.</p>}
    {left.length > 0 && (open ? <div style={{ marginTop: 10 }}>
      <fieldset style={{ border: 'none', margin: 0, padding: 0 }}><legend style={{ padding: 0 }}>Whose super have you sent?</legend>{left.map(p => <label key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}><input type="checkbox" checked={chosen.includes(p.key)} onChange={e => setPick(e.target.checked ? [...chosen, p.key] : chosen.filter(k => k !== p.key))} style={{ width: 22, height: 22 }} />{p.name}, {money(p.cents)}{p.fund ? '' : ' (no fund recorded)'}</label>)}</fieldset>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 6 }}><label>Day you sent it<input type="date" value={day} onChange={e => setDay(e.target.value)} style={{ ...btn, display: 'block', fontSize: 16, background: 'var(--team-field, transparent)' }} /></label><button type="button" data-testid="super-sent-save" disabled={busy || !day || !chosen.length} style={btn} onClick={() => void send(day, chosen)}>{busy ? 'Saving…' : 'Save'}</button><button type="button" style={btn} onClick={() => setOpen(false)}>Cancel</button></div>
    </div> : <button type="button" data-testid="super-sent-open" style={{ ...btn, marginTop: 8 }} onClick={() => setOpen(true)}>Mark super as sent</button>)}
    <p style={{ margin: '8px 0 0', fontSize: 14, color: C.muted }}>Aria does not pay super and does not tell the fund or the ATO. The mark is your own note that you sent it. If a fund sends money back, take the mark off: the date does not move. The rule is Payday Super, as read on <a href={source} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>ato.gov.au</a> on {formatAuDate(readOn)}. Pay made outside your usual pay days can have longer, and Aria does not work that out.</p>
  </div>
}

/** On the payroll page: what to keep aside, and each run whose super is still to go. */
export function SuperToPay({ stamp = '' }: { /** Changes when the runs on the page do. */ stamp?: string }) {
  const [d, setD] = useState<SuperBoard | null>(null), [failed, setFailed] = useState(false)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<SuperBoard>('/api/staff/payroll/super', { quiet: true })); setFailed(false) } catch { setFailed(true) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load, stamp])
  const box: React.CSSProperties = { background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 16, marginBottom: 20, color: C.text, fontSize: 14.5, lineHeight: 1.5 }
  if (failed && !d) return <section style={box}><p style={{ margin: 0 }}>Super could not be worked out just now. <button type="button" style={btn} onClick={() => void load()}>Try again</button></p></section>
  if (!d) return <section aria-busy="true" style={{ ...box, minHeight: 80 }}>Working out super…</section>
  const a = d.aside, waiting = d.runs.filter(r => r.state !== 'sent'), late = waiting.filter(r => r.state === 'late')
  const part = (label: string, cents: number, est?: boolean) => cents > 0 && <li key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0' }}><span>{label}{est ? ' (an estimate)' : ''}</span><b style={{ whiteSpace: 'nowrap' }}>{money(cents)}</b></li>
  return <section aria-label="Super to pay" data-testid="super-to-pay" data-aside={a.total_cents} style={box}>
    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{a.total_cents > 0 ? `Keep ${money(a.total_cents)} aside for super` : 'No super to keep aside right now'}</h2>
    {late.length > 0 && <p role="alert" style={{ margin: '6px 0 0', color: C.red, fontWeight: 600 }}>{money(late.reduce((t, r) => t + r.unsent_cents, 0))} on {late.length} pay run{late.length > 1 ? 's' : ''} is past its date and not marked as sent.</p>}
    {a.total_cents > 0 && <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, maxWidth: 520 }}>
      {part('Approved pay runs, not marked as sent', a.owed_cents)}{part('Pay runs not approved yet', a.draft_cents)}{part('Hours worked since, not on a pay run', a.worked_cents, true)}{part(`Shifts still to come, to ${formatAuDate(d.week_to)}`, a.rostered_cents, true)}
    </ul>}
    {a.unknown.length > 0 && <p style={{ margin: '6px 0 0', color: C.amber }}>Not counted, because their hours have no pay rate: {names(a.unknown)}. The real figure is higher.</p>}
    <p style={{ margin: '6px 0 0', color: C.muted }}>Super follows every pay now, not every quarter. Hours worked are looked at from {formatAuDate(d.worked_from)}. Leave and allowances that are not on a pay run yet are not in the estimate, and neither are wages or tax.</p>
    {waiting.length > 0 && <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>{waiting.map(r => <li key={r.run_id} data-testid="super-run" data-run-id={r.run_id} data-state={r.state} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid ' + C.line }}>
      <span style={{ flex: '1 1 260px', minWidth: 0 }}><b>{formatAuDate(r.period_start)} to {formatAuDate(r.period_end)}</b><span style={{ display: 'block', color: tone(r.state) }}>{superWords(r)}</span>{r.no_fund.length > 0 && <span style={{ display: 'block', color: C.amber }}>No super fund recorded for {names(r.no_fund)}.</span>}</span>
      <Link href={`/dashboard/staff/payroll/${r.run_id}`} style={btn}>Open</Link>
    </li>)}</ul>}
    {d.runs.length > 0 && waiting.length === 0 && <p style={{ margin: '8px 0 0', color: C.ok }}>Super is marked as sent on every approved pay run since 1 July 2026.</p>}
  </section>
}
