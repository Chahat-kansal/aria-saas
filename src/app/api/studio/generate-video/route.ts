export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, validateQuery } from '@/lib/api/validate'
import { guardUrl } from '@/lib/security/url-guard'
import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId'
import { isStudioVideoUnlocked, requireStudioVideo } from '@/lib/studio/paid-media-gate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ job_id: z.string().optional(), prompt: z.string().optional(), access: z.string().optional() }).passthrough()

// M21 — a video prompt and an optional source image URL. The handler keeps its own messages.
const GenerateVideoBody = z.object({
  prompt: z.string().nullish(),
  image_url: z.string().nullish(),
}).passthrough()

// Veo model. Cost-optimized default. Swap to 'veo-3.1-generate-preview' for the
// higher-quality, more expensive tier. When Gemini Omni Flash's developer API
// ships (announced Google I/O 2026), swap this to the Omni model id.
const VEO_MODEL = 'veo-3.1-fast-generate-preview'
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta'

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, GenerateVideoBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body.prompt) return NextResponse.json({ error: 'prompt required' }, { status: 400 })

  const key = process.env.GEMINI_API_KEY
  if (!key) {
    return NextResponse.json({
      error: 'video_generation_failed',
      message: 'Veo video requires the Gemini API paid tier — enable billing on your Google AI key.',
    })
  }

  // LIVE-REPAIR-4 A7 — SSRF: the server fetches image_url, so it must pass the shared url-guard
  // (http/https only; no localhost/private/link-local/metadata hosts) — and so must every redirect hop.
  if (body.image_url && !guardUrl(body.image_url).ok) {
    return NextResponse.json({ error: 'image_url must be a public http(s) link' }, { status: 400 })
  }

  // STUDIO-SPEND-GATE — locked until an Aria admin unlocks this business, then a daily limit.
  const businessId = await resolveOwnerBusinessId(supabase, user.id)
  if (!businessId) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const denied = await requireStudioVideo(businessId)
  if (denied) return denied

  const instance: Record<string, unknown> = { prompt: body.prompt }
  if (body.image_url) {
    try {
      let current = body.image_url
      let imgRes: Response | null = null
      for (let hop = 0; hop <= 5; hop++) {
        if (!guardUrl(current).ok) throw new Error('blocked url')
        imgRes = await fetch(current, { redirect: 'manual' })
        const loc = imgRes.status >= 300 && imgRes.status < 400 ? imgRes.headers.get('location') : null
        if (!loc) break
        current = new URL(loc, current).toString()
        imgRes = null
      }
      if (imgRes && imgRes.ok) {
        const buf = await imgRes.arrayBuffer()
        const b64 = Buffer.from(buf).toString('base64')
        const ct = imgRes.headers.get('content-type') ?? 'image/png'
        // Veo predictLongRunning expects bytesBase64Encoded, NOT inlineData
        // (inlineData is the Gemini chat-API format and is rejected by Veo).
        instance.image = { bytesBase64Encoded: b64, mimeType: ct }
      }
    } catch { /* non-fatal — proceed as text-to-video */ }
  }

  const res = await fetch(GEMINI_BASE + '/models/' + VEO_MODEL + ':predictLongRunning', {
    method: 'POST',
    headers: {
      'x-goog-api-key': key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      instances: [instance],
      parameters: {
        aspectRatio: '9:16',
        resolution: '720p',
        durationSeconds: 8, // must be a number, not a string
        // Image-to-video only permits 'allow_adult'; safe for text-to-video too.
        personGeneration: body.image_url ? 'allow_adult' : 'allow_all',
      },
    }),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    let message = 'Veo API error ' + res.status
    if (res.status === 403) {
      message = 'Veo access denied — enable billing on your Google AI project and request Veo API access.'
    } else if (errText) {
      try { const e = JSON.parse(errText); message = (e.error?.message as string) ?? message } catch { /* ok */ }
    }
    return NextResponse.json({ error: 'video_generation_failed', message })
  }

  const data = await res.json() as { name?: string }
  if (!data.name) {
    return NextResponse.json({ error: 'video_generation_failed', message: 'No job ID returned from Veo.' })
  }
  return NextResponse.json({ job_id: data.name, status: 'processing' })
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  // STUDIO-SPEND-GATE — ?access=1 tells the Video tab whether to show the locked notice. It spends nothing.
  if (searchParams.get('access')) {
    const businessId = await resolveOwnerBusinessId(supabase, user.id)
    return NextResponse.json({ unlocked: businessId ? await isStudioVideoUnlocked(businessId) : false })
  }
  const jobId = searchParams.get('job_id')
  const prompt = searchParams.get('prompt') ?? null
  if (!jobId) return NextResponse.json({ error: 'job_id required' }, { status: 400 })

  const key = process.env.GEMINI_API_KEY
  if (!key) return NextResponse.json({ status: 'error', error: 'API key not configured' })

  try {
    const res = await fetch(GEMINI_BASE + '/' + jobId, {
      headers: { 'x-goog-api-key': key },
    })
    if (!res.ok) return NextResponse.json({ status: 'error', error: 'Poll failed: ' + res.status })

    const data = await res.json() as {
      done?: boolean
      error?: { message?: string }
      response?: { generateVideoResponse?: { generatedSamples?: Array<{ video?: { uri?: string } }> } }
    }

    if (!data.done) return NextResponse.json({ status: 'processing' })
    if (data.error) return NextResponse.json({ status: 'failed', error: data.error.message ?? 'Generation failed' })

    const videoUri = data.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri
    if (!videoUri) return NextResponse.json({ status: 'failed', error: 'No video URI in response' })

    // Fetch the video server-side (Google URI requires x-goog-api-key header).
    const videoRes = await fetch(videoUri, { headers: { 'x-goog-api-key': key } })
    if (!videoRes.ok) return NextResponse.json({ status: 'error', error: 'Could not download video from Veo' })

    const videoBuffer = await videoRes.arrayBuffer()
    const { put } = await import('@vercel/blob')
    const blob = await put('aria-studio/veo-' + Date.now() + '.mp4', Buffer.from(videoBuffer), {
      access: 'public',
      contentType: 'video/mp4',
    })

    // Persist to the studio library so the video appears in the Library tab.
    const { supabaseAdmin } = await import('@/lib/supabase-admin')
    const { data: activeBiz } = await supabaseAdmin
      .from('user_active_business')
      .select('business_id')
      .eq('user_id', user.id)
      .maybeSingle()
    const businessId = activeBiz?.business_id ?? null

    let asset = null
    if (businessId) {
      const { data: inserted, error: insertErr } = await supabaseAdmin
        .from('aria_studio_assets')
        .insert({
          business_id: businessId,
          name: 'Veo video',
          prompt,
          enhanced_prompt: null,
          style: 'video',
          format: 'portrait',
          provider: 'veo',
          image_url: blob.url,   // image_url stores the Blob URL (reused for videos)
          video_url: blob.url,   // explicit video_url for UI clarity
          asset_type: 'video',
          folder: 'videos',
          tags: [],
          status: 'ready',
        })
        .select()
        .maybeSingle()
      // The video itself is ready, so the caller still gets it; the failed library save is
      // reported (additive field + log) instead of being swallowed.
      if (insertErr) {
        console.error('[studio/generate-video] library insert failed:', insertErr.message)
        return NextResponse.json({ status: 'completed', url: blob.url, asset: null, library_error: insertErr.message })
      }
      asset = inserted
    }

    return NextResponse.json({ status: 'completed', url: blob.url, asset })
  } catch (e) {
    return NextResponse.json({ status: 'error', error: (e as Error).message ?? 'Unknown error' })
  }
}

export const GET = withErrorCapture('studio/generate-video', _GET)
export const POST = withErrorCapture('studio/generate-video', _POST)
