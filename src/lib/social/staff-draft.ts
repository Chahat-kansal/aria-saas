/**
 * M180c — a post a staff member drafts. It is stored the way Aria's own drafts are (status 'draft', approval 'pending'), so it stands in the owner's list on
 * the Social page and only the owner's Approve (api/social/approve) can move it on. Nothing here approves, schedules or publishes. Server only.
 */
import { randomUUID } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ownerMember } from '@/lib/staff/chat'
import { sendStaffMessage } from '@/lib/staff/messages'
import { platformName } from './can-post'
import { draftedBy, draftedWords } from './drafted-by'

export const PLATFORMS = ['instagram', 'facebook'] as const, MOST_WAITING = 5
type Who = { business_id: string; staff_member_id: string; first_name: string; last_name: string; preferred_name: string | null }
export interface MyDraft { id: string; platform: string; caption: string; image_url: string | null; at: string; state: 'waiting' | 'approved' | 'posted' | 'not_used' }
interface Row { id: string; platform: string; caption: string; image_url: string | null; created_at: string; status: string | null; approval_status: string | null; owner_request: string | null }

export async function myDrafts(me: Who): Promise<MyDraft[]> {
  const { data, error } = await supabaseAdmin.from('social_posts').select('id, platform, caption, image_url, created_at, status, approval_status, owner_request').eq('business_id', me.business_id).like('owner_request', `%(staff ${me.staff_member_id})`).order('created_at', { ascending: false }).limit(20)
  if (error) throw new Error('social_posts read failed: ' + error.message)
  return ((data ?? []) as Row[]).filter(r => draftedBy(r.owner_request)?.id === me.staff_member_id).map(r => ({ id: r.id, platform: platformName(r.platform), caption: r.caption, image_url: r.image_url, at: r.created_at, state: r.status === 'published' ? 'posted' : r.status === 'skipped' || r.status === 'expired' || r.approval_status === 'rejected' ? 'not_used' : r.status === 'draft' && r.approval_status !== 'approved' ? 'waiting' : 'approved' }))
}
export async function draftPost(me: Who, d: { platform: string; caption: string; photo: Uint8Array }): Promise<{ ok: true; id: string; told: boolean } | { ok: false; error: string; status: number }> {
  const no = (error: string, status = 400) => ({ ok: false as const, error, status }), caption = d.caption.trim().slice(0, 2000)
  if (!(PLATFORMS as readonly string[]).includes(d.platform)) return no('Pick where it is for.')
  if (!caption) return no('Write some words for it first.')
  if (d.photo[0] !== 0xff || d.photo[1] !== 0xd8) return no('Use a photo.')
  if ((await myDrafts(me)).filter(x => x.state === 'waiting').length >= MOST_WAITING) return no(`You have ${MOST_WAITING} waiting already. Wait until your manager has looked at them.`, 409)
  const id = randomUUID(), path = `staff-posts/${me.business_id}/${id}.jpg`, up = await supabaseAdmin.storage.from('pos-images').upload(path, d.photo, { contentType: 'image/jpeg', upsert: false })
  if (up.error) { console.error('[staff-draft] photo not saved:', up.error.message); return no('The photo could not be saved. Please try again.', 500) }
  const image_url = supabaseAdmin.storage.from('pos-images').getPublicUrl(path).data.publicUrl
  const name = `${me.preferred_name || me.first_name}${me.last_name ? ' ' + me.last_name.slice(0, 1) + '.' : ''}`
  const { error } = await supabaseAdmin.from('social_posts').insert({ id, business_id: me.business_id, platform: d.platform, caption, hashtags: [], image_url, post_type: 'image', status: 'draft', approval_status: 'pending', owner_request: draftedWords(name, me.staff_member_id) })
  if (error) { console.error('[staff-draft] not saved:', error.message); return no('That was not saved. Please try again.', 500) }
  return { ok: true, id, told: await tellOwner(me, d.platform).catch((e: unknown) => { console.error('[staff-draft] owner not told:', (e as Error).message); return false }) }
}
/** In the app only. The draft is in the owner's list either way. */
async function tellOwner(me: Who, platform: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('businesses').select('user_id').eq('id', me.business_id).maybeSingle(), owner = (data as { user_id?: string | null } | null)?.user_id
  if (error || !owner) return false
  const to = await ownerMember(me.business_id, owner)
  return to === me.staff_member_id ? true : !!(await sendStaffMessage({ businessId: me.business_id, senderId: me.staff_member_id, recipientId: to, subject: '', body: `I drafted a post for ${platformName(platform)}. It is on your Social page, waiting for you to approve it.`, isBroadcast: false }))
}
