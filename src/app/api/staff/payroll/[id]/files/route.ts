export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — a pay run as a file: STP Phase 2 data, the super file, or a per-person summary for MYOB or Employment Hero. Owner only; every download is logged as staff pay data leaving Aria. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { teamGate } from '@/lib/staff/team-actor'
import { loadRunBundle } from '@/lib/staff/pay-run-load'
import { stpData, summaryCsv, superCsv } from '@/lib/staff/pay-files'
import { loadSuperPays } from '@/lib/staff/super-due-load'
import { recordDataExport } from '@/lib/security/export-watch'

const Query = z.object({ kind: z.enum(['stp', 'super', 'myob', 'employment_hero']) }).passthrough()

async function _GET(req: Request, { params }: { params: { id: string } }) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const kind = qp.params.get('kind') as z.infer<typeof Query>['kind']
  const b = await loadRunBundle(g.actor.businessId, params.id)
  if (!b) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!b.lines.length) return NextResponse.json({ error: 'This pay run has nobody in it.' }, { status: 422 })
  const body = kind === 'stp' ? JSON.stringify(stpData(b.run, b.lines, b.employer, b.people), null, 2) : kind === 'super' ? superCsv(b.run, b.lines, b.employer, b.people, (await loadSuperPays(g.actor.businessId)).pays.find(p => p.run_id === b.run.id)?.who) : summaryCsv(kind, b.run, b.lines)
  await recordDataExport({ businessId: g.actor.businessId, userId: g.actor.userId, actor: 'Your account', kind: 'staff', rowCount: b.lines.length, source: `Pay run ${kind} file ${b.run.period_start} to ${b.run.period_end}`, request: req })
  return new NextResponse(body, { headers: { 'Content-Type': kind === 'stp' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="pay-run-${b.run.period_end}-${kind}.${kind === 'stp' ? 'json' : 'csv'}"`, 'Cache-Control': 'no-store' } })
}
export const GET = withErrorCapture('staff/payroll/[id]/files', _GET)
