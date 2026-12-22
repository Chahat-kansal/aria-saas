export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { buildLabourReport } from '@/lib/staff/timesheets'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueDayWindow } from '@/lib/staff/schedule-week'
import { getBid } from '@/lib/auth/get-bid'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ format: z.string().optional(), from: z.string().optional(), to: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ report: [] })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const from = searchParams.get('from') ?? new Date(Date.now() - 14 * 86400_000).toISOString().slice(0, 10)
  const to = searchParams.get('to') ?? new Date().toISOString().slice(0, 10)
  const format = searchParams.get('format') ?? 'json'

  const w = venueDayWindow(from, to, await resolveBusinessTimezone(bid)) // TEAM-1 — venue days, not UTC ones
  const report = await buildLabourReport(bid, w.from, w.to)
  const totalCents = report.reduce((s, r) => s + r.total_pay_cents, 0)
  const totalHours = report.reduce((s, r) => s + r.total_hours, 0)

  if (format === 'csv') {
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const headers = ['Name', 'Position', 'Employment', 'Hours', 'Est. Pay ($)', 'Shifts', 'Approved', 'Pending']
    const rows = report.map(r => [
      r.staff_name, r.position, r.employment_type,
      r.total_hours.toFixed(2), (r.total_pay_cents / 100).toFixed(2),
      String(r.shift_count), String(r.approved_count), String(r.pending_count),
    ])
    const csv = [headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\n')
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="labour-report-${from}-${to}.csv"`,
      },
    })
  }

  return NextResponse.json({ report, totalCents, totalHours: +totalHours.toFixed(2), from, to })
}

export const GET = withErrorCapture('staff/timesheets/report', _GET)
