'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { useEffect, useState, useCallback } from 'react'
import { useStepUp } from '@/components/security/useStepUp'
import { SuperDue } from '@/components/staff/SuperDue'
import { notesToShow } from '@/lib/staff/pay-paid-notes'
import { EarlyPayPanel } from '@/components/staff/EarlyPayPanel'
import { BusinessBank } from '@/components/staff/BusinessBank'
import { leaveLines, loadingLines } from '@/lib/staff/payroll-lines'
import { PAY_FLAG_TEXT, type PayFlag } from '@/lib/staff/award-pay'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { venueToday } from '@/lib/staff/schedule-week'

const C = { bg: 'var(--bg-base)', card: 'var(--bg-surface)', elevated: 'var(--bg-elevated)', text: 'var(--text-primary,#E8EDE7)', muted: 'var(--text-secondary,#A8B5A8)', green: 'var(--team-ok, #7FB897)', darkGreen: 'var(--team-accent, #2D5240)', border: 'var(--divider,rgba(232,237,231,0.08))', red: 'var(--team-bad, #ef4444)', amber: 'var(--team-warn, #f59e0b)', blue: 'var(--team-accent, #60a5fa)' }
const INP = { background: C.elevated, border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 12px', color: C.text, fontSize: 13, outline: 'none' }
const $ = (c: number) => `$${(c / 100).toFixed(2)}`

interface LineItem {
  staff_member_id: string | null; staff_name: string; position: string
  employment_type: string; pay_frequency: string; hours_worked: number
  hourly_rate_cents: number; gross_pay_cents: number; tax_withheld_cents: number
  superannuation_rate: number; super_cents: number; net_pay_cents: number
  ytd_gross_cents: number; bank_bsb: string | null; bank_account: string | null
  timesheet_ids?: string[]
}

interface PayrollRun {
  id: string; period_start: string; period_end: string; status: string
  total_gross_cents: number; total_super_cents: number; total_tax_cents: number
  total_net_estimate_cents: number; staff_count: number; created_at: string
  approved_at: string | null; aba_generated_at: string | null; line_items?: LineItem[]
  /** TEAM-7 — what was left out of this run because another run already holds it, in words. */
  notes?: string | null
}

export default function PayrollPage() {
  // AUTH-HARDEN-1 P3 — changing bank details asks the owner to confirm it's them.
  const { stepUpFetch, sheet: stepUpSheet } = useStepUp('Changing a bank account — confirm it\'s you.')
  const [runs, setRuns] = useState<PayrollRun[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [approving, setApproving] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<string | null>(null)
  // TEAM-7 — said after a pay run is made with some hours left out (they are already in another run), until the next one is made.
  const [notice, setNotice] = useState<string | null>(null)
  // FIX-ROUND-6 P2 — the default period is the 1st–14th of the VENUE's current month. It was
  // `new Date(); setDate(1); toISOString()` — the UTC date of local midnight on the 1st, which on an
  // AU device is the LAST day of the previous month (and the device's month, not the venue's).
  const { business } = useBusinessContext()
  const venueTz = (business as unknown as { timezone?: string | null } | null)?.timezone ?? null
  const [periodStart, setPeriodStart] = useState(() => venueToday(venueTz).slice(0, 8) + '01')
  const [periodEnd, setPeriodEnd] = useState(() => venueToday(venueTz).slice(0, 8) + '14')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [tab, setTab] = useState<'runs' | 'super' | 'settings'>('runs')
  const [staffList, setStaffList] = useState<Array<{ id: string; first_name: string; last_name: string; bank_bsb: string | null; bank_account: string | null; bank_account_number?: string | null; bank_account_name: string | null; tax_free_threshold: boolean }>>([])
  const [savingStaff, setSavingStaff] = useState<string | null>(null)
  const [bankEdits, setBankEdits] = useState<Record<string, { bsb: string; account: string; account_name: string; tax_free: boolean }>>({})

  const read = useReader()
  const load = useCallback(async () => {
    try { setRuns((await read<{ runs?: PayrollRun[] }>('/api/staff/payroll', { what: 'your pay runs' })).runs ?? []) } catch { /* said as a toast */ }
    setLoading(false)
  }, [read])

  // TEAM-7 — the list is light; a run's pay lines are read when it is opened (and again after anything changes them).
  const [linesOf, setLinesOf] = useState<Record<string, LineItem[]>>({})
  useEffect(() => {
    if (!expanded) return
    let live = true
    read<{ run?: { line_items?: LineItem[] | null } }>(`/api/staff/payroll/run?id=${expanded}`, { what: 'the pay run' })
      .then(d => { if (live) setLinesOf(m => ({ ...m, [expanded]: d.run?.line_items ?? [] })) }).catch(() => { /* said as a toast */ })
    return () => { live = false }
  }, [expanded, runs, read])

  // M15 — the reminder opens this page on Super.
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tab') === 'super') setTab('super') }, [])
  useEffect(() => { void load() }, [load])
  useOnDataChanged(() => void load())

  useEffect(() => {
    if (tab === 'settings') {
      read<{ members?: typeof staffList }>('/api/staff/members?status=active', { what: 'your team' }).then(d => {
        setStaffList(d.members ?? [])
        const edits: typeof bankEdits = {}
        for (const m of d.members ?? []) {
          edits[m.id] = { bsb: m.bank_bsb ?? '', account: m.bank_account_number ?? m.bank_account ?? '', account_name: m.bank_account_name ?? `${m.first_name} ${m.last_name}`, tax_free: m.tax_free_threshold !== false }
        }
        setBankEdits(edits)
      }).catch(() => { /* said as a toast */ })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- staffList is only named for its type
  }, [tab, read])

  const create = async () => {
    if (!periodStart || !periodEnd) return
    setCreating(true)
    const r = await saveFetch('/api/staff/payroll', {
      inline: true,
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period_start: periodStart, period_end: periodEnd }),
    })
    const d = await r.json()
    if (d.error) { setNotice(null); alert(d.error) }
    else { setNotice(typeof d.notice === 'string' && d.notice ? d.notice : null); await load(); setExpanded(d.run_id) }
    setCreating(false)
  }

  // TEAM-7 — a pay run that is not approved holds its hours, so no other run can pay them. Cancelling lets go of them.
  const cancel = async (run: PayrollRun) => {
    const sheets = (run.line_items ?? []).reduce((n, l) => n + (l.timesheet_ids ?? []).length, 0)
    const dates = `${new Date(run.period_start).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })} to ${new Date(run.period_end).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}`
    if (!confirm(`Cancel the pay run for ${dates}?\n\nNobody is paid from a cancelled pay run. Its ${sheets} timesheet${sheets === 1 ? '' : 's'}, and any leave, allowances and deductions on it, go back to "not paid yet", so you can make the pay run again.\n\nA cancelled pay run cannot be brought back.`)) return
    setCancelling(run.id)
    const res = await saveFetch(`/api/staff/payroll/${run.id}/cancel`, { inline: true, method: 'POST' })
    const j = await res.json().catch(() => null) as { error?: string; freed?: { timesheets: number; leave_days: number; pay_items: number } } | null
    if (!res.ok) alert(j?.error ?? `The pay run was not cancelled (${res.status}).`)
    else if (j?.freed) setNotice(`Pay run for ${dates} cancelled. ${j.freed.timesheets} timesheet${j.freed.timesheets === 1 ? '' : 's'}${j.freed.leave_days ? `, ${j.freed.leave_days} day${j.freed.leave_days === 1 ? '' : 's'} of leave` : ''}${j.freed.pay_items ? `, ${j.freed.pay_items} regular allowance${j.freed.pay_items === 1 ? '' : 's'} or deduction${j.freed.pay_items === 1 ? '' : 's'}` : ''} can go in a new pay run.`)
    await load()
    setCancelling(null)
  }

  const approve = async (runId: string) => {
    if (!confirm('Approve this payroll run? This will update YTD figures for all staff.')) return
    setApproving(runId)
    const res = await saveFetch('/api/staff/payroll/approve', {
      inline: true,
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run_id: runId }),
    })
    // FIX-MONEY-1 P3 — the response was discarded, so a failed approval (every one, while the route
    // wrote an email into a uuid column) looked like nothing happened. Say what the server said.
    if (!res.ok) {
      const j = await res.json().catch(() => null) as { error?: string } | null
      alert(j?.error ?? `Approval failed (${res.status})`)
    }
    await load()
    setApproving(null)
  }

  const downloadABA = (runId: string) => {
    window.open(`/api/staff/payroll/aba?run_id=${runId}`)
    setTimeout(() => void load(), 2000)
  }

  const saveStaffBanking = async (staffId: string) => {
    const e = bankEdits[staffId]
    if (!e) return
    setSavingStaff(staffId)
    // FIX-MONEY-1 P4 — this sent `bank_account`, which PATCH /api/staff/members/[id] does not write
    // (it writes bank_account_number), so the account number was silently dropped while the BSB was
    // saved. And because the members list does not return bank fields, the form starts empty and
    // `e.bsb || null` overwrote an existing BSB with null. Now: the column the route writes, and only
    // the fields the owner actually filled in (clearing stays on the staff profile page).
    const patch: Record<string, unknown> = { tax_free_threshold: e.tax_free }
    if (e.bsb.trim()) patch.bank_bsb = e.bsb.trim()
    if (e.account.trim()) patch.bank_account_number = e.account.trim()
    if (e.account_name.trim()) patch.bank_account_name = e.account_name.trim()
    const res = await stepUpFetch(`/api/staff/members/${staffId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => null) as { error?: string } | null
      alert(j?.error ?? `Saving bank details failed (${res.status})`)
    }
    setSavingStaff(null)
  }

  const totalGross = runs.reduce((s, r) => s + (r.total_gross_cents || 0), 0)
  const totalTax = runs.reduce((s, r) => s + (r.total_tax_cents || 0), 0)
  const totalSuper = runs.reduce((s, r) => s + (r.total_super_cents || 0), 0)

  return (
    <div style={{ padding: 24, maxWidth: 1000, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      {stepUpSheet}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>Payroll</h1>
          <p style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>Tax withheld · super at 12% or more · ABA bank file export</p>
        </div>
      </div>

      {/* YTD summary */}
      <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10, marginBottom: 20 }}>
        {[
          { label: 'Total gross (all runs)', value: $(totalGross), color: C.text },
          { label: 'Tax withheld (PAYG)', value: $(totalTax), color: C.amber },
          { label: 'Superannuation', value: $(totalSuper), color: C.blue },
        ].map(({ label, value, color }) => (
          <div key={label} style={{ background: C.card, borderRadius: 12, padding: '14px 16px' }}>
            <p style={{ fontSize: 20, fontWeight: 700, fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: 'italic', color }}>{value}</p>
            <p style={{ fontSize: 11, color: C.muted, marginTop: 3 }}>{label}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 20 }}>
        {(['runs', 'super', 'settings'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)} style={{ padding: '7px 16px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: tab === t ? 600 : 400, background: tab === t ? C.darkGreen : 'transparent', color: tab === t ? 'var(--team-on-accent, #9AD0B2)' : C.muted }}>
            {t === 'runs' ? 'Payroll runs' : t === 'super' ? 'Super' : 'Staff bank details'}
          </button>
        ))}
      </div>

      {/* RUNS TAB */}
      {tab === 'super' && <SuperDue />}
      {tab === 'runs' && (
        <>
          {/* New run form */}
          <div style={{ background: 'color-mix(in srgb, var(--team-accent, #2D5240) 8%, transparent)', border: `1px solid color-mix(in srgb, ${C.green} 20%, transparent)`, borderRadius: 12, padding: 16, marginBottom: 20 }}>
            <p style={{ fontSize: 14, fontWeight: 600, color: C.green, marginBottom: 12 }}>New payroll run</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div>
                <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Period start</label>
                <input type="date" value={periodStart} onChange={e => setPeriodStart(e.target.value)} style={INP} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Period end</label>
                <input type="date" value={periodEnd} onChange={e => setPeriodEnd(e.target.value)} style={INP} />
              </div>
              <button onClick={create} disabled={creating} style={{ padding: '8px 20px', borderRadius: 8, background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
                {creating ? 'Generating…' : '✦ Generate payroll run'}
              </button>
            </div>
            <p style={{ fontSize: 11, color: C.muted, marginTop: 8 }}>Pulls all approved timesheets in this period. Tax uses the ATO formula for payments from 1 July 2026.</p>
            <p style={{ fontSize: 14, color: C.muted, marginTop: 4 }}>Hours are only paid once: a timesheet already in another pay run is left out of a new one.</p>
            {notice && <p role="status" style={{ fontSize: 14, color: C.text, marginTop: 10, padding: '10px 12px', borderRadius: 8, background: 'color-mix(in srgb, var(--team-warn, #f59e0b) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--team-warn, #f59e0b) 30%, transparent)', lineHeight: 1.5 }}>{notice}</p>}
          </div>

          {loading ? <p style={{ color: C.muted }}>Loading…</p> : runs.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: C.muted }}>
              <p style={{ fontSize: 15, marginBottom: 6 }}>No payroll runs yet</p>
              <p style={{ fontSize: 13 }}>Approve timesheets first, then generate a payroll run above.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {runs.map(listed => {
                const run: PayrollRun = { ...listed, line_items: linesOf[listed.id] }, linesReady = !!run.line_items
                const isExpanded = expanded === run.id
                const statusColor = run.status === 'approved' ? C.green : run.status === 'draft' ? C.amber : C.muted
                const hasBanking = (run.line_items ?? []).some(l => l.bank_bsb && l.bank_account)
                return (
                  <div key={run.id} style={{ background: C.card, borderRadius: 14, border: `1px solid ${C.border}`, overflow: 'hidden' }}>
                    {/* Run header */}
                    <div className="m-lrow" onClick={() => setExpanded(isExpanded ? null : run.id)}
                      style={{ padding: '14px 18px', cursor: 'pointer', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto auto auto auto', gap: 16, alignItems: 'center' }}>
                      <div>
                        <p style={{ fontWeight: 700, fontSize: 14 }}>{new Date(run.period_start).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })} – {new Date(run.period_end).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                        <p style={{ fontSize: 12, color: C.muted }}>{run.staff_count} staff · {new Date(run.created_at).toLocaleDateString('en-AU')}</p>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ fontSize: 15, fontWeight: 700, color: C.green }}>{$(run.total_gross_cents)}</p>
                        <p style={{ fontSize: 11, color: C.muted }}>gross</p>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ fontSize: 13, color: C.amber }}>{$(run.total_tax_cents)}</p>
                        <p style={{ fontSize: 11, color: C.muted }}>PAYG</p>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ fontSize: 13, color: C.blue }}>{$(run.total_super_cents)}</p>
                        <p style={{ fontSize: 11, color: C.muted }}>super</p>
                      </div>
                      <span style={{ fontSize: 11, padding: '3px 10px', borderRadius: 10, background: `color-mix(in srgb, ${statusColor} 13%, transparent)`, color: statusColor, fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {run.status}
                      </span>
                    </div>

                    {/* Expanded detail */}
                    {isExpanded && (
                      <div style={{ borderTop: `1px solid ${C.border}`, padding: '16px 18px' }}>
                        {/* Action buttons */}
                        <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
                          {run.status === 'draft' && (
                            <button onClick={() => approve(run.id)} disabled={approving === run.id}
                              style={{ padding: '7px 16px', borderRadius: 8, background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 12 }}>
                              {approving === run.id ? 'Approving…' : '✓ Approve payroll run'}
                            </button>
                          )}
                          {/* TEAM-7 — only a run that is not approved can be cancelled; the server refuses anything else, and anyone but the owner. */}
                          {run.status === 'draft' && (
                            <button onClick={() => void cancel(run)} disabled={!linesReady || cancelling === run.id || approving === run.id}
                              style={{ minHeight: 44, padding: '0 16px', borderRadius: 8, background: 'transparent', color: 'var(--team-bad, #FCA5A5)', border: '1px solid color-mix(in srgb, var(--team-bad, #ef4444) 50%, transparent)', cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>
                              {cancelling === run.id ? 'Cancelling…' : 'Cancel this pay run'}
                            </button>
                          )}
                          <button onClick={() => downloadABA(run.id)} disabled={!hasBanking}
                            title={!hasBanking ? 'Add staff bank details in the Settings tab first' : 'Download ABA file for internet banking'}
                            style={{ padding: '7px 16px', borderRadius: 8, background: hasBanking ? 'color-mix(in srgb, var(--team-accent, #60a5fa) 10%, transparent)' : 'transparent', color: hasBanking ? C.blue : C.muted, border: `1px solid ${hasBanking ? `color-mix(in srgb, ${C.blue} 27%, transparent)` : C.border}`, cursor: hasBanking ? 'pointer' : 'not-allowed', fontSize: 12 }}>
                            ↓ Download ABA file {run.aba_generated_at ? '(generated)' : ''}
                          </button>
                          {!linesReady && <p style={{ fontSize: 13, color: C.muted, alignSelf: 'center' }}>Loading the pay lines…</p>}
                          {linesReady && !hasBanking && <p style={{ fontSize: 11, color: C.muted, alignSelf: 'center' }}>Add bank details in &quot;Staff bank details&quot; tab to enable ABA</p>}
                          {/* TEAM-5 — the only page with the pay slip check and the accountant files had no link to it. */}
                          <a href={`/dashboard/staff/payroll/${run.id}`}
                            style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', padding: '0 16px', borderRadius: 8, background: 'transparent', color: C.text, border: `1px solid color-mix(in srgb, ${C.green} 40%, transparent)`, fontSize: 14, textDecoration: 'none', fontWeight: 600 }}>
                            Pay slip check, super, STP and accountant files
                          </a>
                          <a href={`/print/payslip/${run.id}`} target="_blank"
                            style={{ padding: '7px 16px', borderRadius: 8, background: 'color-mix(in srgb, var(--team-accent, #7FB897) 10%, transparent)', color: C.green, border: `1px solid color-mix(in srgb, ${C.green} 27%, transparent)`, fontSize: 12, textDecoration: 'none', fontWeight: 600 }}>
                            🖨 View &amp; print payslips
                          </a>
                        </div>

                        {run.status === 'cancelled' && <p style={{ fontSize: 14, color: C.muted, marginBottom: 12, lineHeight: 1.5 }}>This pay run was cancelled. Nobody is paid from it, and its hours can go in a new pay run.</p>}
                        {notesToShow(run.notes) && <p style={{ fontSize: 14, color: C.text, marginBottom: 12, padding: '10px 12px', borderRadius: 8, background: 'color-mix(in srgb, var(--team-warn, #f59e0b) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--team-warn, #f59e0b) 30%, transparent)', lineHeight: 1.5 }}>{notesToShow(run.notes)}</p>}
                        {/* Line items table */}
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                          <thead>
                            <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                              {['Staff', 'Hours', 'Gross', 'PAYG Tax', 'Super', 'Net Pay', 'YTD Gross'].map(h => (
                                <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontSize: 11, color: C.muted, fontWeight: 600 }}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {(run.line_items ?? []).map((l, i) => (
                              <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                                <td style={{ padding: '8px 10px' }}>
                                  <p style={{ fontWeight: 600, fontSize: 13 }}>{l.staff_name}</p>
                                  <p style={{ fontSize: 11, color: C.muted }}>{l.position} · {l.pay_frequency}</p>
                                </td>
                                <td style={{ padding: '8px 10px' }}>{l.hours_worked?.toFixed(1)}h{leaveLines((l as { leave_items?: Parameters<typeof leaveLines>[0] }).leave_items).map((x, n) => <span key={n} style={{ display: 'block', fontSize: 14, color: C.muted }}>{x.label}: {x.hours} h, {$(x.cents)}</span>)}{loadingLines((l as { leave_loading_items?: Parameters<typeof loadingLines>[0] }).leave_loading_items).map((x, n) => <span key={'l' + n} title={x.reason} style={{ display: 'block', fontSize: 14, color: C.muted }}>{x.label}: {$(x.cents)}</span>)}</td>
                                <td style={{ padding: '8px 10px', color: C.green, fontWeight: 600 }}>{$(l.gross_pay_cents)}</td>
                                <td style={{ padding: '8px 10px', color: C.amber }}>{$(l.tax_withheld_cents)}</td>
                                <td style={{ padding: '8px 10px', color: C.blue }}>{$(l.super_cents)}</td>
                                <td style={{ padding: '8px 10px', fontWeight: 700 }}>{$(l.net_pay_cents)}</td>
                                <td style={{ padding: '8px 10px', color: C.muted }}>{$(l.ytd_gross_cents)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr style={{ borderTop: `2px solid ${C.border}` }}>
                              <td colSpan={2} style={{ padding: '10px 10px', fontWeight: 700 }}>TOTALS</td>
                              <td style={{ padding: '10px 10px', fontWeight: 700, color: C.green }}>{$(run.total_gross_cents)}</td>
                              <td style={{ padding: '10px 10px', fontWeight: 700, color: C.amber }}>{$(run.total_tax_cents)}</td>
                              <td style={{ padding: '10px 10px', fontWeight: 700, color: C.blue }}>{$(run.total_super_cents)}</td>
                              <td style={{ padding: '10px 10px', fontWeight: 700 }}>{$(run.total_net_estimate_cents)}</td>
                              <td />
                            </tr>
                          </tfoot>
                        </table>

                        {/* Fair Work penalty summary */}
                        {(run.line_items ?? []).some(l => (l as any).penalty_extra_cents > 0) && (
                          <div style={{ marginTop: 12, padding: '10px 14px', background: 'color-mix(in srgb, var(--team-warn, #f59e0b) 6%, transparent)', borderRadius: 8, border: `1px solid color-mix(in srgb, var(--team-warn, #f59e0b) 20%, transparent)` }}>
                            <p style={{ fontSize: 12, color: C.amber, fontWeight: 600, marginBottom: 4 }}>⚡ Fair Work penalty rates applied</p>
                            {(run.line_items ?? []).filter(l => (l as any).penalty_extra_cents > 0).map((l, i) => (
                              <p key={i} style={{ fontSize: 11, color: C.muted }}>
                                {l.staff_name}: +{$((l as any).penalty_extra_cents)} award penalty, overtime and minimum-rate top-up
                              </p>
                            ))}
                          </div>
                        )}

                        {/* FIX-MONEY-1 P2 — dates the public-holiday table cannot answer (past its coverage) */}
                        {(run.line_items ?? []).some(l => ((l as { holiday_unknown_dates?: string[] }).holiday_unknown_dates ?? []).length > 0) && (
                          <div style={{ marginTop: 12, padding: '10px 14px', background: 'color-mix(in srgb, var(--team-warn, #f59e0b) 6%, transparent)', borderRadius: 8, border: `1px solid color-mix(in srgb, var(--team-warn, #f59e0b) 20%, transparent)` }}>
                            <p style={{ fontSize: 12, color: C.amber, fontWeight: 600, marginBottom: 4 }}>Public-holiday status unknown — check before approving</p>
                            <p style={{ fontSize: 11, color: C.muted }}>
                              Aria&apos;s holiday list does not cover {[...new Set((run.line_items ?? []).flatMap(l => (l as { holiday_unknown_dates?: string[] }).holiday_unknown_dates ?? []))].sort().join(', ')}. Shifts on those dates were paid at their weekday/Saturday/Sunday rate; if any was a public holiday, the public-holiday penalty is missing.
                            </p>
                          </div>
                        )}

                        {/* FIX-MONEY-1 P8 — what the award engine could not confirm (each priced at the higher rate) */}
                        {(run.line_items ?? []).some(l => ((l as { pay_flags?: string[] }).pay_flags ?? []).length > 0) && (
                          <div style={{ marginTop: 12, padding: '10px 14px', background: 'color-mix(in srgb, var(--team-warn, #f59e0b) 6%, transparent)', borderRadius: 8, border: `1px solid color-mix(in srgb, var(--team-warn, #f59e0b) 20%, transparent)` }}>
                            <p style={{ fontSize: 12, color: C.amber, fontWeight: 600, marginBottom: 4 }}>Check before approving</p>
                            {(run.line_items ?? []).filter(l => ((l as { pay_flags?: string[] }).pay_flags ?? []).length > 0).map((l, i) => (
                              <p key={i} style={{ fontSize: 11, color: C.muted }}>
                                {l.staff_name}: {((l as { pay_flags?: string[] }).pay_flags ?? []).map(f => PAY_FLAG_TEXT[f as PayFlag] ?? f).join('; ')}
                              </p>
                            ))}
                          </div>
                        )}

                        {/* STP & compliance checklist — shown after approval */}
                        {run.status === 'approved' && (
                          <div style={{ marginTop: 16, padding: '14px 16px', background: 'color-mix(in srgb, var(--team-accent, #2D5240) 6%, transparent)', borderRadius: 10, border: `1px solid color-mix(in srgb, var(--team-accent, #7FB897) 20%, transparent)` }}>
                            <p style={{ fontSize: 13, fontWeight: 700, color: C.green, marginBottom: 10 }}>✅ Payroll approved — your next steps</p>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                              {[
                                { done: !!run.aba_generated_at, label: 'Pay staff', detail: 'Download ABA file → upload to your internet banking for bulk payment', link: null },
                                { done: false, label: 'Report to ATO (STP)', detail: 'Lodge via your accounting software (Xero/MYOB) or ATO Business Portal', link: 'https://www.ato.gov.au/businesses-and-organisations/hiring-and-paying-your-workers/single-touch-payroll' },
                                { done: false, label: 'Superannuation', detail: `Pay $${(run.total_super_cents/100).toFixed(2)} to staff super funds via ATO Clearing House (free, <20 staff)`, link: 'https://www.ato.gov.au/businesses-and-organisations/super-for-employers/setting-up-super-for-your-business/small-business-superannuation-clearing-house' },
                                { done: false, label: 'PAYG tax (quarterly)', detail: `Remit $${(run.total_tax_cents/100).toFixed(2)} withheld tax to ATO via your next BAS`, link: 'https://www.ato.gov.au/businesses-and-organisations/preparing-lodging-and-paying/activity-statements/bas-guide' },
                              ].map(({ done, label, detail, link }) => (
                                <div key={label} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                                  <span style={{ fontSize: 13, marginTop: 1, flexShrink: 0 }}>{done ? '✅' : '☐'}</span>
                                  <div>
                                    <p style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{label}
                                      {link && <a href={link} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: C.green, marginLeft: 8, textDecoration: 'none' }}>ATO guide ↗</a>}
                                    </p>
                                    <p style={{ fontSize: 11, color: C.muted, marginTop: 1 }}>{detail}</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <p style={{ fontSize: 11, color: C.muted, marginTop: 12 }}>
                          Tax uses the ATO Schedule 1 formula for payments from 1 July 2026. It does not cover study loans, no tax file number, or foreign residents. Super at {(run.line_items?.[0]?.superannuation_rate ?? 12)}% per Fair Work.
                        </p>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* SETTINGS TAB - Staff bank details */}
      {tab === 'settings' && (
        <div>
          <BusinessBank send={stepUpFetch} />
          <p style={{ fontSize: 13, color: C.muted, marginBottom: 16 }}>Add bank details for each staff member to enable ABA file generation for direct bank payments. Tax-free threshold affects withholding calculation.</p>
          {staffList.length === 0 ? (
            <p style={{ color: C.muted, fontSize: 14 }}>No active staff found. Add staff in Team settings first.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {staffList.map(m => {
                const e = bankEdits[m.id] ?? { bsb: '', account: '', account_name: `${m.first_name} ${m.last_name}`, tax_free: true }
                return (
                  <div key={m.id} style={{ background: C.card, borderRadius: 12, padding: '14px 18px', border: `1px solid ${C.border}` }}>
                    <p style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}>{m.first_name} {m.last_name}</p>
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) auto', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                      <div>
                        <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>BSB (e.g. 062-000)</label>
                        <input value={e.bsb} onChange={ev => setBankEdits(p => ({ ...p, [m.id]: { ...e, bsb: ev.target.value } }))} placeholder="062-000" style={{ ...INP, width: '100%' }} />
                      </div>
                      <div>
                        <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Account number</label>
                        <input value={e.account} onChange={ev => setBankEdits(p => ({ ...p, [m.id]: { ...e, account: ev.target.value } }))} placeholder="12345678" style={{ ...INP, width: '100%' }} />
                      </div>
                      <div>
                        <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Account name</label>
                        <input value={e.account_name} onChange={ev => setBankEdits(p => ({ ...p, [m.id]: { ...e, account_name: ev.target.value } }))} style={{ ...INP, width: '100%' }} />
                      </div>
                      <button onClick={() => saveStaffBanking(m.id)} disabled={savingStaff === m.id}
                        style={{ padding: '8px 14px', borderRadius: 8, background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                        {savingStaff === m.id ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 12, color: C.muted, cursor: 'pointer' }}>
                      <input type="checkbox" checked={e.tax_free} onChange={ev => setBankEdits(p => ({ ...p, [m.id]: { ...e, tax_free: ev.target.checked } }))} />
                      Tax-free threshold claimed (lower withholding — most employees tick this)
                    </label>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
      {/* TEAM-3 — early pay: off until switched on; each request shows its effect on this week's cash before you say yes. */}
      <EarlyPayPanel />
    </div>
  )
}
