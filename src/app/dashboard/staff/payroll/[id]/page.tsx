'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate } from '@/lib/date-au'
import { PayRunExtras } from '@/components/staff/PayRunExtras'
import { withoutSuperSent } from '@/lib/staff/pay-super'
import { leaveLines, loadingLines } from '@/lib/staff/payroll-lines'
import { useEffect, useState, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'

interface PayrollRun {
  id: string
  period_start: string
  period_end: string
  status: string
  total_gross_cents: number
  total_super_cents: number
  total_net_estimate_cents: number
  staff_count: number
  approved_at: string | null
  /** What was left out of this run, in words (hours already in another run). */
  notes?: string | null
  /** The run's own copy of each person's line, with the pay split by type when the run kept one. */
  line_items?: Array<{ staff_member_id: string | null; staff_name: string; pay_lines?: PayLineRow[]; leave_items?: Parameters<typeof leaveLines>[0]; leave_loading_items?: Parameters<typeof loadingLines>[0]; correction_items?: Array<{ id: string; label: string; cents: number }> }>
}

/** TEAM-7 (bar 24) — one type of pay on a person's line: hours, rate, dollars and why. */
interface PayLineRow { type: string; label: string; hours: number; rate_cents: number; cents: number; reason: string; multiplier: number | null; casual_loading_cents: number | null }

interface LineItem {
  id: string
  staff_member_id?: string | null
  staff_name: string
  position: string
  employment_type: string
  hours_worked: number
  hourly_rate_cents: number
  gross_pay_cents: number
  superannuation_rate: number
  super_cents: number
  net_estimate_cents: number
}

const dollar = (cents: number) => `$${((Number(cents) || 0) / 100).toFixed(2)}`

export default function PayrollRunPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [run, setRun] = useState<PayrollRun | null>(null)
  const [lines, setLines] = useState<LineItem[]>([])
  const [loading, setLoading] = useState(true)
  const [approving, setApproving] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [toast, setToast] = useState('')

  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(''), 6000) }

  const read = useReader()
  const load = useCallback(() => {
    read<{ run?: PayrollRun; lines?: LineItem[] }>(`/api/staff/payroll/${id}`, { what: 'this pay run' })
      .then(j => { setRun(j.run ?? null); setLines(j.lines ?? []) }).catch(() => { /* said as a toast */ }).finally(() => setLoading(false))
  }, [id, read])
  useEffect(load, [load])
  useOnDataChanged(load)

  const approve = async () => {
    if (!confirm('Approve this payroll run? This will lock all included timesheets.')) return
    setApproving(true)
    const r = await saveFetch(`/api/staff/payroll/${id}`, {
      inline: true,
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'approved' }),
    })
    setApproving(false)
    if (r.ok) {
      showToast('Payroll run approved')
      setRun(prev => prev ? { ...prev, status: 'approved', approved_at: new Date().toISOString() } : prev)
    } else {
      showToast('Approval failed')
    }
  }

  // TEAM-7 — cancel a run that is not approved, so its hours can go in a new one. Asks first and says what it lets go of.
  const timesheetCount = (run?.line_items ?? []).reduce((n, l) => n + (((l as { timesheet_ids?: string[] }).timesheet_ids ?? []).length), 0)
  const cancel = async () => {
    if (!run) return
    if (!confirm(`Cancel this pay run for ${formatAuDate(run.period_start) || run.period_start} to ${formatAuDate(run.period_end) || run.period_end}?\n\nNobody is paid from a cancelled pay run. Its ${timesheetCount} timesheet${timesheetCount === 1 ? '' : 's'}, and any leave, allowances and deductions on it, go back to "not paid yet", so you can make the pay run again.\n\nA cancelled pay run cannot be brought back.`)) return
    setCancelling(true)
    const r = await saveFetch(`/api/staff/payroll/${id}/cancel`, { inline: true, method: 'POST' })
    setCancelling(false)
    const j = await r.json().catch(() => null) as { error?: string; freed?: { timesheets: number; leave_days: number; pay_items: number } } | null
    if (!r.ok) { alert(j?.error ?? `The pay run was not cancelled (${r.status}).`); return }
    const f = j?.freed
    showToast(f ? `Pay run cancelled. ${f.timesheets} timesheet${f.timesheets === 1 ? '' : 's'}${f.leave_days ? `, ${f.leave_days} day${f.leave_days === 1 ? '' : 's'} of leave` : ''}${f.pay_items ? `, ${f.pay_items} regular allowance${f.pay_items === 1 ? '' : 's'} or deduction${f.pay_items === 1 ? '' : 's'}` : ''} can go in a new pay run.` : 'Pay run cancelled.')
    setRun(prev => prev ? { ...prev, status: 'cancelled' } : prev)
  }
  const ownLine = (l: LineItem) => (run?.line_items ?? []).find(x => (l.staff_member_id && x.staff_member_id === l.staff_member_id) || (!l.staff_member_id && x.staff_name === l.staff_name))
  const splitOf = (l: LineItem): PayLineRow[] | null => {
    const mine = (run?.line_items ?? []).find(x => (l.staff_member_id && x.staff_member_id === l.staff_member_id) || (!l.staff_member_id && x.staff_name === l.staff_name))
    return mine?.pay_lines?.length ? mine.pay_lines : null
  }
  const anySplit = lines.some(l => splitOf(l))

  if (loading) return <div className="p-6 text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>Loading…</div>
  if (!run) return <div className="p-6 text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>Payroll run not found.</div>

  return (
    <div className="p-6 max-w-4xl space-y-6" style={{ color: 'var(--text-primary, #E8EDE7)' }}>
      <header className="flex justify-between items-baseline flex-wrap gap-4">
        <div>
          <button onClick={() => router.push('/dashboard/staff/payroll')} className="text-sm mb-1 block hover:underline" style={{ color: 'var(--team-accent, #7FB897)', minHeight: 44 }}>
            ← Back to payroll
          </button>
          <h1 className="text-2xl font-medium">
            Payroll {formatAuDate(run.period_start) || run.period_start} – {formatAuDate(run.period_end) || run.period_end}
          </h1>
        </div>
        <div className="flex gap-2">
          <a href={`/api/staff/payroll/${id}/export`}
            className="px-3 py-1.5 text-sm rounded hover:opacity-80"
            style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.08))', color: 'var(--text-secondary, #A8B5A8)' }}>
            Xero CSV ↓
          </a>
          {run.status === 'draft' && (
            <button onClick={cancel} disabled={cancelling || approving}
              className="px-3 py-1.5 text-sm rounded hover:opacity-80 disabled:opacity-50"
              style={{ minHeight: 44, background: 'transparent', border: '1px solid color-mix(in srgb, var(--team-bad, #ef4444) 50%, transparent)', color: 'var(--team-bad, #FCA5A5)' }}>
              {cancelling ? 'Cancelling…' : 'Cancel this pay run'}
            </button>
          )}
          {run.status === 'draft' && (
            <button onClick={approve} disabled={approving}
              className="px-4 py-1.5 text-sm rounded font-medium disabled:opacity-50"
              style={{ background: 'var(--team-accent, #16a34a)', color: 'var(--team-on-accent, #fff)' }}>
              {approving ? 'Approving…' : 'Approve payroll'}
            </button>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: 'Total gross', value: dollar(run.total_gross_cents) },
          { label: 'Superannuation', value: dollar(run.total_super_cents) },
          { label: 'Net estimate', value: dollar(run.total_net_estimate_cents) },
        ].map(c => (
          <div key={c.label} className="rounded-lg p-4"
            style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
            <div className="text-xs mb-1" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{c.label}</div>
            <div className="text-xl font-medium" style={{ whiteSpace: 'nowrap' }}>{c.value}</div>
          </div>
        ))}
      </div>

      {run.status === 'cancelled' && (
        <p className="text-sm rounded-lg p-3" style={{ background: 'color-mix(in srgb, var(--team-bad, #ef4444) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--team-bad, #ef4444) 30%, transparent)' }}>
          This pay run was cancelled. Nobody is paid from it, and its hours can go in a new pay run.
        </p>
      )}
      {withoutSuperSent(run.notes) && (
        <p data-testid="pay-run-left-out" data-count={/^(\d+) timesheet/.exec(run.notes ?? '')?.[1] ?? 'unknown'} className="text-sm rounded-lg p-3" style={{ background: 'color-mix(in srgb, var(--team-warn, #f59e0b) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--team-warn, #f59e0b) 30%, transparent)' }}>
          {withoutSuperSent(run.notes)}
        </p>
      )}

      {run.status === 'approved' && run.approved_at && (
        <p className="text-xs text-[color:var(--team-ok,#34d399)]">
          Approved {new Date(run.approved_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}
        </p>
      )}

      <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ background: 'var(--bg-elevated, #1A2620)', borderBottom: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
              {['Staff', 'Position', 'Hours', 'Rate/hr', 'Gross', 'Super (%)', 'Net'].map(h => (
                <th key={h} className="text-left px-4 py-3 text-xs uppercase tracking-wide font-medium"
                  style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(l => { const split = splitOf(l); return [
              <tr key={l.id} data-testid="pay-run-row" data-staff-id={l.staff_member_id ?? 'unknown'} data-hours={(Number(l.hours_worked) || 0).toFixed(2)} data-cents={Number(l.gross_pay_cents) || 0} style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.04))' }}>
                <td className="px-4 py-3 font-medium">
                  {l.staff_name}
                  {/* Job 9 — a fix to a closed week, paid here. */}
                  {(ownLine(l)?.correction_items ?? []).map(c => <span key={c.id} className="block text-sm font-normal" style={{ color: 'var(--team-warn, #F2C078)', maxWidth: 320 }}>{c.label} ({dollar(c.cents)})</span>)}
                  {/* TEAM-7 (bar 24) — open a person to see their pay for the hours split by type. */}
                  {split && (
                    <button onClick={() => setOpen(open === l.id ? null : l.id)} aria-expanded={open === l.id}
                      className="block text-sm hover:underline" style={{ color: 'var(--team-accent, #7FB897)', minHeight: 44 }}>
                      {open === l.id ? 'Hide pay by type' : 'Show pay by type'}
                    </button>
                  )}
                </td>
                <td className="px-4 py-3" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{l.position}</td>
                <td className="px-4 py-3">{Number(l.hours_worked).toFixed(1)}h
                  {/* Bar 8 — paid leave is its own type, beside the hours worked and never inside them. */}
                  {leaveLines(ownLine(l)?.leave_items).map((x, i) => <span key={i} title={x.reason} data-testid="pay-line" data-type="leave" data-hours={x.hours} data-rate-cents={x.rate_cents} data-cents={x.cents} className="block text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{x.label}: {x.hours} h at {dollar(x.rate_cents)} = {dollar(x.cents)}</span>)}
                  {/* TEAM-8 — the award's extra payment on annual leave, with its clause when the pointer rests on it and on the pay slip below. */}
                  {loadingLines(ownLine(l)?.leave_loading_items).map((x, i) => <span key={'l' + i} title={x.reason} data-testid="pay-line" data-type="leave_loading" data-hours={x.hours} data-cents={x.cents} className="block text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{x.label}: {dollar(x.cents)}</span>)}
                </td>
                <td className="px-4 py-3">{dollar(l.hourly_rate_cents)}</td>
                <td className="px-4 py-3 font-medium">{dollar(l.gross_pay_cents)}</td>
                <td className="px-4 py-3" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                  {dollar(l.super_cents)} ({Number(l.superannuation_rate).toFixed(1)}%)
                </td>
                <td className="px-4 py-3">{dollar(l.net_estimate_cents)}</td>
              </tr>,
              split && open === l.id && (
                <tr key={l.id + '-split'} style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.04))', background: 'var(--bg-elevated, #1A2620)' }}>
                  <td colSpan={7} className="px-4 py-3">
                    <div className="m-table-scroll" style={{ overflowX: 'auto' }}>
                    <table className="w-full text-sm">
                      <thead>
                        <tr>{['Type of pay', 'Hours', 'Rate an hour', 'Amount', 'Why'].map(h => <th key={h} className="text-left py-1 pr-3 text-xs uppercase tracking-wide font-medium" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {split.map((p, i) => (
                          <tr key={i} style={{ borderTop: '1px solid var(--divider, rgba(232,237,231,0.06))', verticalAlign: 'top' }}>
                            <td className="py-2 pr-3 font-medium" style={{ whiteSpace: 'nowrap' }}>{p.label}</td>
                            <td className="py-2 pr-3" style={{ whiteSpace: 'nowrap' }}>{p.hours > 0 ? `${(Number(p.hours) || 0).toFixed(2)} h` : ''}</td>
                            <td className="py-2 pr-3" style={{ whiteSpace: 'nowrap' }}>{p.hours > 0 ? dollar(p.rate_cents) : ''}{p.hours > 0 && p.multiplier == null && p.type !== 'timesheet_higher' ? ' (award rate unknown)' : ''}</td>
                            <td className="py-2 pr-3 font-medium" style={{ whiteSpace: 'nowrap' }}>{dollar(p.cents)}</td>
                            <td className="py-2" style={{ color: 'var(--text-secondary, #A8B5A8)', lineHeight: 1.45 }}>
                              {p.reason}{p.casual_loading_cents != null ? ` Casual loading inside this line: ${dollar(p.casual_loading_cents)}.` : ''}
                            </td>
                          </tr>
                        ))}
                        <tr style={{ borderTop: '1px solid var(--divider, rgba(232,237,231,0.12))' }}>
                          <td className="py-2 pr-3 font-medium" colSpan={3}>Pay for the hours (before allowances and leave)</td>
                          <td className="py-2 pr-3 font-medium">{dollar(split.reduce((s, p) => s + (Number(p.cents) || 0), 0))}</td>
                          <td className="py-2" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>The lines above add up to this, to the cent.</td>
                        </tr>
                      </tbody>
                    </table>
                    </div>
                  </td>
                </tr>
              ),
            ] })}
          </tbody>
        </table>
      </div>

      {lines.length > 0 && !anySplit && (
        <p className="text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
          This pay run was made before Aria kept each person&apos;s pay split by type, so there is no split to show for it.
        </p>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-lg px-4 py-2 text-sm shadow-lg z-50"
          style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.08))' }}>
          {toast}
        </div>
      )}
      {/* TEAM-3 — pay slip check, Payday Super date, files for other software, and STP lodging once a service is connected. */}
      {id && <PayRunExtras runId={String(id)} />}
    </div>
  )
}
