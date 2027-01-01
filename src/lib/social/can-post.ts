/**
 * M180 — can this post go out by itself at the time the owner picked? Asked BEFORE it is scheduled, and again when its
 * time comes, by the same rule. Pure, so the publisher and the screens cannot disagree.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export interface PostLike { platform: string | null | undefined; image_url?: string | null; video_url?: string | null }
export interface ConnectionLike { is_active?: boolean | null; instagram_account_id?: string | null; platform_page_id?: string | null; token_expires_at?: string | null }

const NAMES: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', google_business: 'Google Business', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', twitter: 'X' }
export const platformName = (p: string | null | undefined): string => NAMES[String(p ?? '').toLowerCase()] ?? (p ? String(p).replace(/_/g, ' ') : 'That platform')

/** The two the scheduled publisher can send to (api/social/posts/[id]/publish). */
const SENDS_TO = ['instagram', 'facebook']

/** Null when it can go. Otherwise what is in the way, in words the owner can act on. */
export function whyItCannotGo(post: PostLike, conn: ConnectionLike | null | undefined, now: Date = new Date()): string | null {
  const p = String(post.platform ?? '').toLowerCase(), name = platformName(p)
  if (!conn || conn.is_active === false) return `${name} is not connected. Connect it under Social first, then pick a time.`
  if (!SENDS_TO.includes(p)) return `Aria cannot send to ${name} at a set time yet. Publish it from the Social page instead.`
  if (p === 'instagram' ? !conn.instagram_account_id : !conn.platform_page_id) return `${name} is only half connected: no ${p === 'instagram' ? 'Instagram account' : 'Facebook page'} was chosen. Connect it again under Social.`
  if (conn.token_expires_at && Date.parse(conn.token_expires_at) <= now.getTime()) return `The ${name} connection has run out. Connect it again under Social, then pick a time.`
  if (post.video_url) return 'Aria cannot send a video at a set time yet. Publish it from the Social page instead.'
  if (p === 'instagram' && !post.image_url) return 'Instagram needs a picture. Add one, then pick a time.'
  return null
}

type Db = Pick<SupabaseClient, 'from'>
/** The connections of one business, by platform. */
export async function connectionsOf(db: Db, businessId: string): Promise<{ by: Map<string, ConnectionLike>; error: string | null }> {
  const { data, error } = await db.from('social_connections').select('platform, is_active, instagram_account_id, platform_page_id, token_expires_at').eq('business_id', businessId).eq('is_active', true)
  return { by: new Map(((data ?? []) as Array<ConnectionLike & { platform: string }>).map(c => [c.platform, c])), error: error?.message ?? null }
}
export const NOT_CHECKED = 'Aria could not check whether that platform is connected, so nothing was scheduled. Please try again.'
