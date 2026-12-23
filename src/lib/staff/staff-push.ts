/**
 * TEAM-2 — web push to a staff member's own phone, and to the owner's, for team notices.
 *
 * INERT UNTIL THE KEYS EXIST: with no VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY nothing is sent and the staff app does not
 * mention notifications at all. The notice is still in the inbox either way.
 *
 * Staff devices live in `push_tokens` (one row per browser, the subscription as JSON), NOT in `push_subscriptions`:
 * owner alerts fan out to every push_subscriptions row of the business, so a staff phone stored there would receive the
 * owner's decisions. Server only.
 */
import webpush from 'web-push'
import { supabaseAdmin } from '@/lib/supabase-admin'

export interface PushText { title: string; body: string; url: string; tag?: string }
export interface WebSub { endpoint: string; p256dh: string; auth: string }

let configured = false
export function pushReady(): boolean {
  if (configured) return true
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) return false
  try { webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'mailto:hello@ariaos.site', pub, priv); configured = true } catch (e) { console.error('[staff-push] VAPID keys refused:', (e as Error).message); return false }
  return true
}
/** The key a browser needs to subscribe. null = push is off, and the app says nothing about it. */
export const publicPushKey = (): string | null => (pushReady() ? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? process.env.VAPID_PUBLIC_KEY ?? null : null)

export const tokenOf = (s: WebSub) => JSON.stringify({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth })
export function subOf(token: string): WebSub | null {
  try { const j = JSON.parse(token) as Partial<WebSub>; return j.endpoint && j.p256dh && j.auth ? { endpoint: j.endpoint, p256dh: j.p256dh, auth: j.auth } : null } catch { return null }
}

type Sender = (sub: WebSub, payload: string) => Promise<unknown>
const real: Sender = (s, payload) => webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)
const gone = (e: unknown) => { const c = (e as { statusCode?: number })?.statusCode; return c === 404 || c === 410 }

/** Returns how many of this person's devices took it. 0 with no keys, no devices, or every device refusing. */
export async function pushToStaff(businessId: string, userId: string, text: PushText, send: Sender = real): Promise<number> {
  if (!pushReady()) return 0
  const { data, error } = await supabaseAdmin.from('push_tokens').select('id,token').eq('business_id', businessId).eq('user_id', userId).eq('platform', 'web')
  if (error) { console.error('[staff-push] push_tokens read failed:', error.message); return 0 }
  let sent = 0
  for (const row of (data ?? []) as Array<{ id: string; token: string }>) {
    const sub = subOf(row.token)
    if (!sub) continue
    try { await send(sub, JSON.stringify(text)); sent++ } catch (e) {
      // The browser has dropped this subscription: stop sending to it.
      if (gone(e)) { const { error: delErr } = await supabaseAdmin.from('push_tokens').delete().eq('id', row.id); if (delErr) console.error('[staff-push] stale device not removed:', delErr.message) }
      else console.warn('[staff-push] send failed:', (e as Error)?.message)
    }
  }
  return sent
}

/** The owner's devices are the ones the owner app already registered (push_subscriptions). */
export async function pushToOwner(businessId: string, text: PushText, send: Sender = real): Promise<number> {
  if (!pushReady()) return 0
  const { data, error } = await supabaseAdmin.from('push_subscriptions').select('id,endpoint,keys').eq('business_id', businessId).eq('disabled', false)
  if (error) { console.error('[staff-push] push_subscriptions read failed:', error.message); return 0 }
  let sent = 0
  for (const s of (data ?? []) as Array<{ id: string; endpoint: string; keys: { p256dh?: string; auth?: string } | null }>) {
    if (!s.keys?.p256dh || !s.keys.auth) continue
    try { await send({ endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth }, JSON.stringify(text)); sent++ } catch (e) {
      // Kept, switched off: the owner app can switch the same device back on.
      if (gone(e)) { const { error: offErr } = await supabaseAdmin.from('push_subscriptions').update({ disabled: true }).eq('id', s.id); if (offErr) console.error('[staff-push] stale owner device not switched off:', offErr.message) }
      else console.warn('[staff-push] owner send failed:', (e as Error)?.message)
    }
  }
  return sent
}

export async function saveStaffDevice(businessId: string, userId: string, sub: WebSub): Promise<string | null> {
  const { error } = await supabaseAdmin.from('push_tokens').upsert({ business_id: businessId, user_id: userId, token: tokenOf(sub), platform: 'web' }, { onConflict: 'business_id,token' })
  return error ? error.message : null
}
export async function staffDevices(businessId: string, userId: string): Promise<Array<{ id: string; endpoint: string }>> {
  const { data, error } = await supabaseAdmin.from('push_tokens').select('id,token').eq('business_id', businessId).eq('user_id', userId).eq('platform', 'web')
  if (error) throw new Error('push_tokens read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; token: string }>).flatMap(r => { const s = subOf(r.token); return s ? [{ id: r.id, endpoint: s.endpoint }] : [] })
}
/** Turning notifications off on one phone forgets that phone only. */
export async function removeStaffDevice(businessId: string, userId: string, endpoint: string): Promise<string | null> {
  const mine = (await staffDevices(businessId, userId)).filter(d => d.endpoint === endpoint).map(d => d.id)
  if (!mine.length) return null
  const { error } = await supabaseAdmin.from('push_tokens').delete().in('id', mine).eq('user_id', userId)
  return error ? error.message : null
}
