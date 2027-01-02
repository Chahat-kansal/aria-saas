export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// M265 / M268 — one list of every report: the ready ones, what Ask Aria made, and what is emailed. The owner, or a manager the owner lets see
// reports; what only the owner may open is not in a manager's list. Opening one is still decided by the page or route it opens.
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { managerBid } from '@/lib/access/manager-bid'
import { maySeeReports, resolveMembership } from '@/lib/access/membership'
import { loadLibrary } from '@/lib/reports/library-store'

async function _GET() {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const bid = await managerBid(user.id), who = bid ? await resolveMembership(user.id, bid) : null
    if (!bid || !maySeeReports(who)) return NextResponse.json({ error: 'Only the owner, or a manager the owner lets see reports, can open these.' }, { status: 403 })
    return NextResponse.json(await loadLibrary(bid, !!who?.is_owner))
  } catch (e) {
    console.error('[reports/library]', (e as Error).message)
    return NextResponse.json({ error: 'The list of reports could not be read just now. Try again.' }, { status: 500 })
  }
}
export const GET = withErrorCapture('reports/library', _GET)
