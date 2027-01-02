export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { withErrorCapture } from '@/lib/api/with-error-capture'
import { linkDay, loadDeliveries } from '@/lib/reports/deliveries-store'
import { reportPage } from '@/lib/reports/send-scheduled-reports'
import { readLink } from '@/lib/staff/private-link'

/** A report holds takings: no search engine, no cache on the way, no address passed on to another site, nothing it could run. */
const HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; frame-ancestors 'none'" }
const page = (html: string, status = 200) => new Response(html.includes('name="viewport"') ? html : html.replace(/<head>/i, '<head><meta name="viewport" content="width=device-width,initial-scale=1">'), { status, headers: HEADERS })
const closed = (why: string, status: number) => page(`<!DOCTYPE html><html lang="en"><head><title>Report</title></head><body style="font:16px/1.5 system-ui;margin:0;padding:32px 20px;color:#1B2A22;background:#F5F3EC"><p>${why}</p></body></html>`, status)

/** M267 — what a text or a phone alert links to: one report, as it stood when it was sent, for two weeks. */
async function _GET(_req: Request, { params }: { params: Promise<{ token: string }> | { token: string } }) {
  const t = readLink('report', (await params).token), day = t ? linkDay(t.version) : null
  if (!t || !day) return closed('This link is no longer open. Ask the shop for the report.', 410)
  // The first sending of that day fixes the figures. Nothing sent, nothing to open.
  const sent = (await loadDeliveries(t.businessId)).filter(d => d.report_id === t.id && d.day === day).sort((a, b) => a.at.localeCompare(b.at))[0]
  const p = sent ? await reportPage(t.businessId, t.id, new Date(sent.at)) : null
  return p ? page(p.html) : closed('This report is no longer there. Ask the shop for it.', 410)
}
export const GET = withErrorCapture('public/report', _GET)
