export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { ownerRoute } from '@/lib/staff/team-actor'
import { NextResponse } from 'next/server'
import { recordDataExport } from '@/lib/security/export-watch'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { hoursByPerson, hoursCsv, hoursHtml, pricedSheets, weekCsv } from '@/lib/staff/hours-export'
import type { Checked } from '@/lib/staff/timesheet-check'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ end_date: z.string().optional(), format: z.string().optional(), start_date: z.string().optional(), detail: z.string().optional() }).passthrough()

// SCAM-FIX-1 P4 — was a local getBid that trusted user_active_business as-is. That row is written
// from the browser and its RLS checks only user_id, so a signed-in user could point it at another
// business and export that business's staff pay data. The canonical getBid verifies the user owns
// the business or is a POS user of it (userCanUseBusiness) before returning it.

async function _GET(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { user, bid } = g


  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const startDate = searchParams.get('start_date')
  const endDate = searchParams.get('end_date')
  const format = searchParams.get('format') ?? 'csv'

  if (!startDate || !endDate) return NextResponse.json({ error: 'start_date and end_date required' }, { status: 400 })
  if (!['csv', 'pdf'].includes(format)) return NextResponse.json({ error: 'format must be csv or pdf' }, { status: 400 })

  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) return NextResponse.json({ error: 'The last day has to be on or after the first day.' }, { status: 400 })
  if (Date.parse(endDate) - Date.parse(startDate) > 366 * 86_400_000) return NextResponse.json({ error: 'Pick a year or less.' }, { status: 400 })

  // TEAM-5 — ?detail=1 is one line a shift (the week on screen); without it, one line a person.
  // SCAM-FIX-1 P4 (sibling sweep) — a failed read is an error, never an empty payroll file.
  const detail = searchParams.get('detail') === '1'
  let sheets: Checked[] = [], people: Awaited<ReturnType<typeof hoursByPerson>> = { rows: [], waiting: 0 }
  try { if (detail) sheets = await pricedSheets(bid, startDate, endDate); else people = await hoursByPerson(bid, startDate, endDate) } catch (e) {
    console.error('[timesheets/export]', e instanceof Error ? e.message : String(e))
    return NextResponse.json({ error: 'Could not read the timesheets' }, { status: 500 })
  }
  const rows = people.rows

  // SCAM-5 — staff pay data leaving the system: logged for the owner; large/out-of-hours → owner card.
  await recordDataExport({
    businessId: bid, userId: user.id, actor: user.email ?? 'Your account',
    kind: 'staff', rowCount: detail ? sheets.length : rows.length,
    source: `Payroll export (${format.toUpperCase()}) ${startDate} to ${endDate}`, request: req,
  })

  if (format === 'csv') {
    const csv = detail ? weekCsv(sheets) : hoursCsv(rows, people.waiting, startDate, endDate)
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="payroll-' + startDate + '-to-' + endDate + '.csv"',
      },
    })
  }

  // PDF via chromium
  const html = hoursHtml(rows, people.waiting, startDate, endDate)
  try {
    const chromium = (await import('@sparticuz/chromium')).default
    const puppeteer = (await import('puppeteer-core')).default
    const browser = await puppeteer.launch({ args: chromium.args, defaultViewport: null, executablePath: await chromium.executablePath(), headless: true })
    const page = await browser.newPage()
    await page.setContent(html, { waitUntil: 'load' })
    const pdfUint8 = await page.pdf({ format: 'A4', margin: { top: '20mm', bottom: '20mm', left: '20mm', right: '20mm' }, printBackground: true })
    await browser.close()
    const pdfBuffer = Buffer.from(pdfUint8)
    return new NextResponse(pdfBuffer, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="payroll-' + startDate + '-to-' + endDate + '.pdf"',
      },
    })
  } catch {
    return new NextResponse(html, {
      headers: {
        'Content-Type': 'text/html',
        'Content-Disposition': 'inline',
      },
    })
  }
}

export const GET = withErrorCapture('pos/timesheets/export', _GET)
