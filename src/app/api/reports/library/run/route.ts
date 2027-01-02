export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// M265 / M269 — work one report out for the dates, shop and kind of product picked: on the screen, as a spreadsheet, or as a PDF.
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { managerBid } from '@/lib/access/manager-bid'
import { maySeeReports, resolveMembership } from '@/lib/access/membership'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { generateReport, type ReportType } from '@/lib/inventory/reports'
import { generateReportPdf, renderReportHtml } from '@/lib/inventory/report-pdf'
import { libraryFor, sectionsCsv } from '@/lib/reports/library'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => !isNaN(Date.parse(d + 'T12:00:00Z')))
const Query = z.object({ type: z.string(), from: day, to: day, outlet_id: z.string().uuid().optional(), category: z.string().max(120).optional(), format: z.enum(['json', 'csv', 'pdf']).optional() }).passthrough()

async function _GET(req: Request) {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const g = (k: string) => q.params.get(k), type = g('type') as ReportType, from = g('from')!, to = g('to')!, format = g('format') ?? 'json'
  if (to < from || (Date.parse(to) - Date.parse(from)) / 86400_000 > 366) return NextResponse.json({ error: 'Pick dates in order, a year at most.' }, { status: 400 })
  try {
    const bid = await managerBid(user.id), who = bid ? await resolveMembership(user.id, bid) : null
    if (!bid || !maySeeReports(who)) return NextResponse.json({ error: 'Only the owner, or a manager the owner lets see reports, can open this.' }, { status: 403 })
    const entry = libraryFor({ owner: !!who?.is_owner }).find(e => e.run === type)
    if (!entry) return NextResponse.json({ error: 'There is no such report.' }, { status: 404 })
    // A shop that was picked has to be this business's own.
    let outlet: string | null = null
    if (g('outlet_id')) {
      const { data, error } = await supabaseAdmin.from('pos_outlets').select('id').eq('id', g('outlet_id')!).eq('business_id', bid).maybeSingle()
      if (error) throw new Error('shops could not be read: ' + error.message)
      if (!data) return NextResponse.json({ error: 'That shop could not be found.' }, { status: 404 })
      outlet = entry.shop ? String(data.id) : null
    }
    // The stock reports have always been for one shop: the one picked, or the main one. The two that join areas take every shop together.
    const report = await generateReport(supabaseAdmin, bid, type, 'daily', outlet ?? (entry.area === 'Stock' ? await resolveOutletId(supabaseAdmin, bid) : null), undefined, { from, to, category: entry.category ? g('category') : null })
    const name = `${type.replace(/_/g, '-')}-${from}-to-${to}`
    if (format === 'csv') return new Response('\uFEFF' + sectionsCsv(report.title, entry.dates ? report.period_label : 'As it stands now', report.sections, report.note), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"`, 'Cache-Control': 'private, no-store' } })
    if (format === 'pdf') return new Response(new Uint8Array(await generateReportPdf(renderReportHtml(report))), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}.pdf"`, 'Cache-Control': 'private, no-store' } })
    return NextResponse.json({ report })
  } catch (e) {
    console.error('[reports/library/run]', type, (e as Error).message)
    return NextResponse.json({ error: 'This report could not be worked out just now. Try again.' }, { status: 500 })
  }
}
export const GET = withErrorCapture('reports/library/run', _GET)
