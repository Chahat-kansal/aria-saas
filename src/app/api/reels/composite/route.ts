export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { requirePaidMedia } from '@/lib/studio/paid-media-gate'
import { withErrorCapture } from '@/lib/api/with-error-capture'

// M21 — the character image and the background it is to sit on. The handler keeps its own message.
const CompositeBody = z.object({
  influencer_url: z.string().nullish(),
  background_url: z.string().nullish(),
}).passthrough()

const FAL_KEY = process.env.FAL_API_KEY ?? ''

async function _POST(req: NextRequest) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, CompositeBody)
  if ('error' in parsed) return parsed.error
  const { influencer_url, background_url } = parsed.data
  if (!influencer_url || !background_url) 
    return NextResponse.json({ error: 'influencer_url and background_url required' }, { status: 400 })

  if (!FAL_KEY) return NextResponse.json({ error: 'FAL_API_KEY not configured' }, { status: 503 })

  // PAID-MEDIA-LIMITS — daily limit per person, counted just before the paid call.
  const limited = await requirePaidMedia('reel-cutout', user.id)
  if (limited) return limited

  // Use fal.ai iclight or image-to-image to composite influencer onto background
  // Simple approach: use GPT Image 2 style compositing via fal.ai
  try {
    const res = await fetch('https://queue.fal.run/fal-ai/imageutils/rembg', {
      method: 'POST',
      headers: { 'Authorization': `Key ${FAL_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: influencer_url }),
      signal: AbortSignal.timeout(25000),
    })
    const d = await res.json().catch(() => ({}))
    // rembg removes background, returns image with transparent bg
    // LIVE-REPAIR-3 D3 — no image back is a failure. This used to answer with the ORIGINAL
    // influencer image as `composited_url`, as if compositing had worked.
    const noBackground = res.ok ? d?.image?.url : undefined
    if (!noBackground) {
      return NextResponse.json({ error: 'Compositing failed: no image returned' }, { status: 502 })
    }
    return NextResponse.json({ composited_url: noBackground, background_url })
  } catch (e: any) {
    // LIVE-REPAIR-3 D3 — was a silent fallback to the original image; now an honest error.
    return NextResponse.json({ error: 'Compositing failed: ' + (e?.message ?? 'unknown error') }, { status: 502 })
  }
}

export const POST = withErrorCapture('reels/composite', _POST)
