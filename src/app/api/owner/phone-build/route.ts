export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { buildId, OS } from '@/lib/owner-phone/about'

// ARIA-PHONE-7 — GET /api/owner/phone-build → { version, build }. Which version is live now, so Settings can say whether this phone is running it.
async function _GET() {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ version: OS.version, build: buildId() }, { headers: { 'Cache-Control': 'private, no-store' } })
}
export const GET = withErrorCapture('owner/phone-build', _GET)
