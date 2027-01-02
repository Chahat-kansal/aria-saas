export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M122 — ?business_id=: the bills already confirmed, line by line, each price beside the one before it. The owner, as for the scan itself. No model. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { requireOwner, resolveMembership } from '@/lib/access/membership'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { keptBills, type ScanRow } from '@/lib/inventory/kept-bills'

const Query = z.object({ business_id: z.string().optional() }).passthrough()
const READ = 400, SHOW = 50
async function _GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const c = await ownerRouteContext(q.params.get('business_id'))
  if (!c.ok) return c.res
  const no = requireOwner(await resolveMembership(c.userId, c.businessId))
  if (no) return no
  const { data, error } = await supabaseAdmin.from('pos_receipt_scans').select('id, supplier_name, invoice_number, invoice_date, grand_total, created_at, line_items').eq('business_id', c.businessId).order('created_at', { ascending: false }).limit(READ)
  if (error) { console.error('[receipt-scan/kept]', error.message); return NextResponse.json({ error: 'Your confirmed bills could not be read just now.' }, { status: 500 }) }
  return NextResponse.json({ bills: keptBills((data ?? []) as ScanRow[]).slice(0, SHOW) })
}
export const GET = withErrorCapture('aria/receipt-scan/kept', _GET)
