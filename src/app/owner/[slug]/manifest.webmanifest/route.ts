export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { ownerManifest } from '@/lib/owner-app/pwa'

// PARITY-14+15 P1 — the owner app's own install manifest (shortcuts + share target). Browsers fetch a
// manifest WITHOUT cookies, so this is public — it carries only what any public page by slug already
// shows: the venue's name and slug. No figures, no ids.
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> | { slug: string } }) {
  const params = 'then' in ctx.params ? await ctx.params : ctx.params
  const id = await resolveBusinessId(supabaseAdmin, params.slug)
  if (!id) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const { data, error } = await supabaseAdmin.from('businesses').select('name, slug').eq('id', id).maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'not found' }, { status: 404 })
  return NextResponse.json(ownerManifest({ slug: String(data.slug ?? params.slug), name: String(data.name ?? 'Aria') }), {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' },
  })
}
