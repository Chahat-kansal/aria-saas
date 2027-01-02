// MS-WATCH — the cashier report's cancelled sales, drawer openings and discounts read where the till writes them.
import { expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
// Which shop this is has its own tests (src/lib/auth/shop-wall.test.ts).
vi.mock('@/lib/access/membership', () => ({ reportsDenied: async () => null }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b', userCanUseBusiness: async () => true }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ ...(h.db.client as object), auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria-insights', () => ({ generateInsight: async () => ({ bullets: [] }) }))
import { GET } from './route'
it('each is counted for the person, and one with no person on it is nobody’s', async () => {
  const at = '2027-01-04T01:00:00.000Z', b = { business_id: 'b', created_at: at }
  h.db = memoryDb({ user_active_business: [{ user_id: 'u', business_id: 'b' }], pos_users: [{ id: 'm', business_id: 'b', name: 'Maya', display_name: 'Maya K' }],
    pos_sales: [{ id: 's1', ...b, status: 'completed', served_by: 'Maya', total_amount: 18, discount_amount: 1 }], pos_sale_items: [{ id: 'i', ...b, sale_id: 's1', quantity: 2, unit_price: 10, discount_percent: 10 }],
    pos_audit_log: [{ id: 'a', ...b, action: 'void', pos_user_id: 'm' }, { id: 'c', ...b, action: 'drawer_opened', pos_user_id: 'm' }, { id: 'd', ...b, action: 'drawer_opened', pos_user_id: null }, { id: 'e', ...b, action: 'refund', pos_user_id: 'm' }] })
  const { rows } = await (await GET(new Request('http://x?from=2027-01-04&to=2027-01-04'), undefined as never)).json()
  expect(rows.map((r: Record<string, unknown>) => [r.name, r.voids, r.noSaleOpens, r.discountTotal])).toEqual([['Maya', 1, 1, 3], ['Unknown', 0, 1, 0]])
})
