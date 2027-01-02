export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M80-2 — for a shop's customer pages: is "Powered by Aria" on them? Says nothing else about the shop, and nothing about its plan. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { showsMark } from '@/lib/brand/powered-by'

export async function GET(req: Request) {
  const q = validateQuery(req, z.object({ of: z.string().max(120).optional() }).passthrough())
  if ('error' in q) return q.error
  const of = q.params.get('of') ?? ''
  const bid = of ? await resolveBusinessId(supabaseAdmin, of).catch(() => null) : null
  return NextResponse.json({ shown: bid ? await showsMark(bid) : true }, { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=300' } })
}
