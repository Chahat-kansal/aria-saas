export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access'
import { saveSharedFiles } from '@/lib/owner-app/share-save'
import { askLandingUrl, sharedText } from '@/lib/owner-app/pwa'

// PARITY-14+15 P1 — the manifest's share_target action. Normally owner-sw.js catches this POST first
// (it works offline-first and keeps the files across a sign-in). This route is the fallback for a phone
// whose service worker is not running: same checks, same save, then a 303 to Ask with the files attached.
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> | { slug: string } }) {
  const params = 'then' in ctx.params ? await ctx.params : ctx.params
  const origin = new URL(req.url).origin
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(origin + '/login?next=' + encodeURIComponent('/owner/' + params.slug), 303)
  const businessId = await resolveBusinessId(supabaseAdmin, params.slug)
  const denied = await verifyBusinessAccess(user.id, businessId)
  if (denied || !businessId) return NextResponse.redirect(origin + '/dashboard', 303)
  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.redirect(origin + '/dashboard/ask-aria', 303)
  const r = await saveSharedFiles(businessId, user.id, form.getAll('files'))
  const text = sharedText({ title: form.get('title') as string | null, text: form.get('text') as string | null, url: form.get('url') as string | null })
  return NextResponse.redirect(origin + askLandingUrl(r.fileIds, text), 303)
}
