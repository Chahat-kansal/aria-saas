export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60
/** TEAM-3 — the staff report builder. Owner only. Running a report writes nothing; taking a file is recorded like every other staff export. */
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { recordDataExport } from '@/lib/security/export-watch'
import { ownerRoute } from '@/lib/staff/team-actor'
import { DATASETS, EVERY_WEEK, OPS, PERIODS, READY, type DatasetId, type Op, type PeriodKind } from '@/lib/staff/report-builder'
import { FORMATS, reportFile, type Format } from '@/lib/staff/report-file'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { buildReport, dropReport, loadSaved, loadSchedules, reportById, saveReport, setSchedule } from '@/lib/staff/report-store'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
async function _GET() {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const [saved, schedules] = await Promise.all([loadSaved(g.bid), loadSchedules(g.bid)])
  return NextResponse.json({ datasets: DATASETS, periods: PERIODS, ops: OPS, ready: READY, every_week: EVERY_WEEK, saved, schedules, email: g.user.email ?? null })
}
const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]], id = z.string().max(40)
const Def = z.object({
  dataset: z.enum(DATASETS.map(d => d.id) as [DatasetId, ...DatasetId[]]), fields: z.array(id).min(1).max(16), filters: z.array(z.object({ field: id, op: z.enum(keys<Op>(OPS)), value: z.string().max(80) })).max(6),
  group_by: id.nullable(), sort: z.object({ field: id, desc: z.boolean() }).nullable(), period: z.object({ kind: z.enum(keys<PeriodKind>(PERIODS)), from: z.string().nullish(), to: z.string().nullish() }),
})
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('run'), def: Def }), z.object({ action: z.literal('file'), def: Def, name: z.string().trim().max(80), /** TEAM-7 — left out = the spreadsheet text it always was. */ format: z.enum(keys<Format>(FORMATS)).optional() }),
  z.object({ action: z.literal('save'), id: id.optional(), name: z.string().trim().min(2).max(80), def: Def }), z.object({ action: z.literal('drop'), id }),
  z.object({ action: z.literal('schedule'), id, frequency: z.enum(['weekly', 'monthly']).nullable(), day: z.number().int().min(1).max(7) }),
])
async function _POST(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.bid
  if (b.action === 'run' || b.action === 'file') {
    const r = await buildReport(bid, b.def)
    if ('error' in r) return no(r.error)
    if (b.action === 'run') return NextResponse.json(r)
    await recordDataExport({ businessId: bid, userId: g.user.id, actor: g.user.email ?? 'Your account', kind: 'staff', rowCount: r.result.rows.length, source: 'Staff report: ' + (b.name || 'unnamed'), request: req })
    const format = b.format ?? 'csv', { data: biz, error } = await supabaseAdmin.from('businesses').select('name').eq('id', bid).maybeSingle()
    if (error) console.error('[staff-report] business name not read:', error.message)   // the file then has no shop name on it
    const file = await reportFile(format, b.name || 'Staff report', (biz as { name?: string } | null)?.name ?? '', b.def, r)
    return new Response(new Uint8Array(file), { headers: { 'Content-Type': FORMATS[format], 'Content-Disposition': `attachment; filename="${(b.name || 'staff-report').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${format}"` } })
  }
  if (b.action === 'save') {
    if (READY.some(r => r.id === b.id)) return no('A ready report keeps its shape. Save your version under a new name.')
    const mine = { id: b.id ?? randomUUID(), name: b.name, def: b.def }, probe = await buildReport(bid, b.def)   // never keep one that cannot run
    if ('error' in probe) return no(probe.error)
    const err = await saveReport(bid, mine)
    return err ? no(err, 409) : NextResponse.json({ ok: true, id: mine.id })
  }
  const report = await reportById(bid, b.id)
  if (!report) return no('That report was not found.', 404)
  if (b.action === 'drop') {
    if (READY.some(r => r.id === b.id)) return no('Ready reports stay on the list.')
    const err = await setSchedule(bid, report, null, 1, '')
    if (err) return no('Its email could not be turned off, so it was kept. Try again.', 500)
    await dropReport(bid, b.id)
    return NextResponse.json({ ok: true })
  }
  if (!g.user.email) return no('Your login has no email address to send to.')
  if (b.frequency && report.def.period.kind === 'custom') return no('This report has fixed dates, so every email would be the same. Pick “Last week” or “Last month”, save it, then set the email.')
  const err = await setSchedule(bid, report, b.frequency, b.day, g.user.email)
  return err ? no('That could not be saved. Try again.', 500) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/reports/builder', _GET)
export const POST = withErrorCapture('staff/reports/builder', _POST)
