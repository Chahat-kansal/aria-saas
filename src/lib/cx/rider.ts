/**
 * CX-APP-2 — the shop's own driver shares where they are with the one customer waiting. The link carries its own
 * proof (nobody can make one up), and the position goes from phone to phone: it is never saved.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const sign = (what: string) => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new Error('rider links need the server key')
  return createHmac('sha256', key).update('rider:' + what).digest('base64url').slice(0, 24)
}
export const riderToken = (orderId: string) => orderId + '.' + sign(orderId)
export function orderFromToken(token: string): string | null {
  const [id, sig] = token.split('.')
  if (!id || !sig || !/^[0-9a-f-]{36}$/i.test(id)) return null
  const a = Buffer.from(sig), b = Buffer.from(sign(id))
  return a.length === b.length && timingSafeEqual(a, b) ? id : null
}
/** Known only to the driver's page and the customer's own order page. */
export const riderChannel = (orderId: string) => 'rider-' + sign('channel:' + orderId)
/** Over, or too old to be a delivery still on its way. */
export const riderClosed = (o: { status: string | null; created_at: string | null; fulfillment_type: string | null }, now = Date.now()) =>
  o.fulfillment_type !== 'delivery' || ['completed', 'cancelled', 'rejected', 'archived'].includes(o.status ?? '') || now - new Date(o.created_at ?? 0).getTime() > 12 * 3600_000
