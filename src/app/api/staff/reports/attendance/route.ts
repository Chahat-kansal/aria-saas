export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { ownerRoute } from '@/lib/staff/team-actor'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { buildAttendanceReport } from '@/lib/staff/reports'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ format: z.string().optional(), from: z.string().optional(), to: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const from = searchParams.get('from') ?? new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10)
  const to = searchParams.get('to') ?? new Date().toISOString().slice(0, 10)
  const fmt = searchParams.get('format') ?? 'json'

  const rows = await buildAttendanceReport(bid, from, to)

  if (fmt === 'csv') {
    const header = 'staff_name,position,shifts_scheduled,shifts_worked,attendance_rate,late_clockins,avg_variance_minutes,total_hours_worked,total_hours_rostered'
    const lines = rows.map(r =>
      [r.staff_name, r.position, r.shifts_scheduled, r.shifts_worked, r.attendance_rate, r.late_clockins, r.avg_variance_minutes, r.total_hours_worked, r.total_hours_rostered].join(',')
    )
    const csv = [header, ...lines].join('\n')
    return new Response(csv, {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="attendance-${from}-${to}.csv"` },
    })
  }

  return NextResponse.json({ from, to, rows })
}

export const GET = withErrorCapture('staff/reports/attendance', _GET)
