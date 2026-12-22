export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { superGuaranteePct } from '@/lib/staff/pay-tax'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { generateXeroCsv } from '@/lib/staff/payroll-csv'
import type { PayrollLineItem } from '@/lib/staff/payroll'
import { getBid } from '@/lib/auth/get-bid'
import { recordDataExport } from '@/lib/security/export-watch'

async function _GET(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const [runQ, linesQ, bizQ] = await Promise.all([
    supabase.from('payroll_runs').select('period_start, period_end, status').eq('id', params.id).eq('business_id', bid).maybeSingle(),
    supabase.from('payroll_line_items').select('*').eq('payroll_run_id', params.id),
    supabase.from('businesses').select('name').eq('id', bid).maybeSingle(),
  ])

  // SCAM-FIX-1 P4 — read the errors. A failed line-items read used to fall through as `[]`, so the
  // owner downloaded a valid-looking payroll CSV with no staff in it (and the export alarm logged 0 rows).
  if (runQ.error) return NextResponse.json({ error: 'Could not read the payroll run' }, { status: 500 })
  if (!runQ.data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (linesQ.error) return NextResponse.json({ error: 'Could not read the payroll lines' }, { status: 500 })
  if (bizQ.error) console.error('[staff/payroll/export] business name read failed:', bizQ.error.message)

  const lines = (linesQ.data ?? []).map(l => ({ // eslint-disable-line
    staff_member_id: l.staff_member_id as string | null,
    staff_name: String(l.staff_name),
    position: String(l.position ?? ''),
    employment_type: String(l.employment_type ?? 'casual'),
    pay_frequency: String(l.pay_frequency ?? 'fortnightly'),
    hours_worked: Number(l.hours_worked) || 0,
    hourly_rate_cents: Number(l.hourly_rate_cents) || 0,
    gross_pay_cents: Number(l.gross_pay_cents) || 0,
    superannuation_rate: Number(l.superannuation_rate) || superGuaranteePct(),
    super_cents: Number(l.super_cents) || 0,
    tax_withheld_cents: Number(l.tax_withheld_cents) || 0,
    net_pay_cents: Number(l.net_estimate_cents ?? l.net_pay_cents) || 0,
    timesheet_ids: (l.timesheet_ids as string[]) ?? [],
    allowances_cents: 0, ytd_gross_cents: 0,
    bank_bsb: null, bank_account: null, bank_account_name: null, tax_free_threshold: false,
  })) as PayrollLineItem[]

  const csv = generateXeroCsv(
    lines,
    String(runQ.data.period_start),
    String(runQ.data.period_end),
    String(bizQ.data?.name ?? 'Business'),
  )

  // SCAM-5 — staff pay data leaving the system: logged for the owner; large/out-of-hours → owner card.
  await recordDataExport({
    businessId: bid, userId: user.id, actor: user.email ?? 'Your account',
    kind: 'staff', rowCount: lines.length,
    source: `Payroll run CSV ${String(runQ.data.period_start)} to ${String(runQ.data.period_end)}`, request: req,
  })

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="payroll-${runQ.data.period_start}-${runQ.data.period_end}.csv"`,
    },
  })
}

export const GET = withErrorCapture('staff/payroll/[id]/export', _GET)
