// STUDIO-SPEND-GATE (2 Jan 2027) — Studio's image and video routes call paid models on Aria's own keys.
// Until now any signed-in owner could run them without limit. Two checks, both on the server:
//   1. VIDEO is locked unless an Aria admin has unlocked that business (Admin → Features → Studio video).
//   2. IMAGES and unlocked VIDEO have a daily limit per business.
//
// The unlock is the feature_flags row below: a business is unlocked only when it is named in
// enabled_for_business_ids (or the flag is switched on for everyone). enabled_for_plans is ignored on
// purpose — the column defaults to {pro,enterprise}, so reading it would unlock paying plans by accident.
// No row, or a failed read, means LOCKED: a fault must never open spending.
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { rateLimit } from '@/lib/security/rate-limit'

export const STUDIO_VIDEO_FLAG = 'studio_paid_video'
export const STUDIO_IMAGES_PER_DAY = 30
export const STUDIO_VIDEOS_PER_DAY = 5
const DAY = 86400

export const VIDEO_LOCKED_MESSAGE =
  'AI video is locked for your business. Contact Aria support to have it switched on. Images and your library still work.'

export async function isStudioVideoUnlocked(businessId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('feature_flags')
    .select('is_globally_enabled, enabled_for_business_ids, disabled_for_business_ids')
    .eq('flag_key', STUDIO_VIDEO_FLAG)
    .maybeSingle()
  if (error) {
    console.error('[studio-spend-gate] unlock not read, staying locked:', error.message)
    return false
  }
  if (!data) return false
  if (((data.disabled_for_business_ids as string[] | null) ?? []).includes(businessId)) return false
  if (data.is_globally_enabled) return true
  return ((data.enabled_for_business_ids as string[] | null) ?? []).includes(businessId)
}

function wait(seconds: number): string {
  const hours = Math.ceil(seconds / 3600)
  return hours <= 1 ? 'in about an hour' : `in about ${hours} hours`
}

/** null = go ahead. Counts the attempt, so call it last, just before the paid request. */
export async function requireStudioVideo(businessId: string): Promise<NextResponse | null> {
  if (!(await isStudioVideoUnlocked(businessId))) {
    return NextResponse.json({ error: 'studio_video_locked', message: VIDEO_LOCKED_MESSAGE }, { status: 403 })
  }
  const r = await rateLimit(`studio-video:${businessId}`, STUDIO_VIDEOS_PER_DAY, DAY, { failClosed: true })
  if (r.allowed) return null
  return NextResponse.json(
    { error: 'studio_video_daily_limit', message: `You have reached today's limit of ${STUDIO_VIDEOS_PER_DAY} AI videos. Try again ${wait(r.retryAfter)}.` },
    { status: 429, headers: { 'Retry-After': String(Math.max(1, r.retryAfter)) } },
  )
}

/** null = go ahead. The Studio page shows `error` as it stands, so it is a sentence, with `code` for machines. */
export async function requireStudioImage(businessId: string): Promise<NextResponse | null> {
  const r = await rateLimit(`studio-image:${businessId}`, STUDIO_IMAGES_PER_DAY, DAY, { failClosed: true })
  if (r.allowed) return null
  return NextResponse.json(
    { error: `You have reached today's limit of ${STUDIO_IMAGES_PER_DAY} AI images. Try again ${wait(r.retryAfter)}.`, code: 'studio_image_daily_limit' },
    { status: 429, headers: { 'Retry-After': String(Math.max(1, r.retryAfter)) } },
  )
}

// PAID-MEDIA-LIMITS (2 Jan 2027) — four older tools that also spend on Aria's own keys and had no daily limit.
// Counted per signed-in PERSON, not per business: three of the routes take no verified business, and one
// person with several businesses must not get several allowances.
export const PAID_MEDIA_LIMITS = {
  'reel-restyle': { perDay: 5, name: 'video restyles' },
  'reel-background': { perDay: 10, name: 'video background removals' },
  'reel-cutout': { perDay: 30, name: 'picture cutouts' },
  'project-image': { perDay: 30, name: 'AI images' },
  'voiceover': { perDay: 20, name: 'voiceovers' },
  'social-image': { perDay: 30, name: 'AI post images' },
  'social-reel': { perDay: 5, name: 'AI reels' },
} as const

/** null = go ahead. Counts the attempt, so call it last, just before the paid request. */
export async function requirePaidMedia(tool: keyof typeof PAID_MEDIA_LIMITS, userId: string): Promise<NextResponse | null> {
  const { perDay, name } = PAID_MEDIA_LIMITS[tool]
  const r = await rateLimit(`paid-media:${tool}:${userId}`, perDay, DAY, { failClosed: true })
  if (r.allowed) return null
  return NextResponse.json(
    { error: `You have reached today's limit of ${perDay} ${name}. Try again ${wait(r.retryAfter)}.`, code: 'paid_media_daily_limit' },
    { status: 429, headers: { 'Retry-After': String(Math.max(1, r.retryAfter)) } },
  )
}
