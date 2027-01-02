/** M97e — one customer's receipts from every shop they use. The sign-in proves who they are; only their own customer record at each shop is read. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { toAESTWallClock } from '@/lib/date-au'
import { dayWords } from '@/lib/public/answers'

export interface MyReceipt { id: string; shop: string; slug: string | null; logo: string | null; day: string; amount: number; refund: boolean; /** null = an older sale with no link. */ href: string | null }
export interface MyReceipts { list: MyReceipt[]; /** Ask again with this for the ones before. */ before: string | null; shops: number }
export const PAGE = 40
type Cust = { id: string; business_id: string }
/** `identityId` comes from the signed-in session, never from the address or the page. */
export async function myReceipts(identityId: string, before: string | null = null): Promise<MyReceipts> {
  const people = await supabaseAdmin.from('pos_customers').select('id, business_id').eq('loyalty_identity_id', identityId).is('deleted_at', null).order('created_at', { ascending: true }).limit(200)
  if (people.error) throw new Error('pos_customers read failed: ' + people.error.message)
  const mine = (people.data ?? []) as Cust[]
  if (!mine.length) return { list: [], before: null, shops: 0 }
  const at = before && Number.isFinite(Date.parse(before)) ? new Date(before).toISOString() : null
  let q = supabaseAdmin.from('pos_sales').select('id, business_id, customer_id, total_amount, status, created_at, receipt_token').in('customer_id', mine.map(c => c.id)).in('status', ['completed', 'refunded'])
  if (at) q = q.lt('created_at', at)
  const [sales, shops] = await Promise.all([
    q.order('created_at', { ascending: false }).limit(PAGE + 1),
    supabaseAdmin.from('businesses').select('id, name, slug, logo_url, timezone').in('id', [...new Set(mine.map(c => c.business_id))]).limit(200),
  ])
  const bad = sales.error ?? shops.error
  if (bad) throw new Error('receipts read failed: ' + bad.message)
  const home = new Map(mine.map(c => [c.id, c.business_id])), shop = new Map(((shops.data ?? []) as Array<{ id: string; name: string | null; slug: string | null; logo_url: string | null; timezone: string | null }>).map(s => [s.id, s]))
  const rows = (sales.data ?? []) as Array<{ id: string; business_id: string; customer_id: string; total_amount: number | null; status: string; created_at: string; receipt_token: string | null }>, page = rows.slice(0, PAGE)
  return {
    // A sale counts as theirs only at the shop their customer record belongs to.
    list: page.filter(s => home.get(s.customer_id) === s.business_id && shop.has(s.business_id)).map(s => {
      const b = shop.get(s.business_id)!, ymd = toAESTWallClock(s.created_at, b.timezone).toISOString().slice(0, 10), amount = Number(s.total_amount) || 0
      return { id: s.id, shop: b.name || 'A shop', slug: b.slug, logo: b.logo_url, day: `${dayWords(ymd)} ${ymd.slice(0, 4)}`, amount, refund: s.status === 'refunded' || amount < 0, href: s.receipt_token ? `/receipt/${s.id}?t=${encodeURIComponent(s.receipt_token)}` : null }
    }),
    before: rows.length > PAGE ? page[page.length - 1].created_at : null, shops: new Set(mine.map(c => c.business_id)).size,
  }
}
