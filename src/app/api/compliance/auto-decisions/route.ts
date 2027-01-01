export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** M16 — which of the decisions in lib/aria/decides.ts are on for this business, and the owner's policy words from them. Owner only. Reads only. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ownerRoute } from '@/lib/staff/team-actor'
import { decidesNow } from '@/lib/aria/decides-load'
import { policyWords } from '@/lib/aria/decides'

async function _GET() {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const [now, biz] = await Promise.all([decidesNow(g.bid), supabaseAdmin.from('businesses').select('name,email').eq('id', g.bid).maybeSingle()])
  if (biz.error) throw new Error('businesses read failed: ' + biz.error.message)
  const b = biz.data as { name: string | null; email: string | null } | null
  return NextResponse.json({ now, words: policyWords(now, b?.name ?? '', b?.email ?? null) })
}
export const GET = withErrorCapture('compliance/auto-decisions', _GET)
