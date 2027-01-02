/** BEAT-THEM-3 — the weekly group figures hold only shops whose owner said yes. */
import { beforeEach, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
import { GET } from './route'
const ids = Array.from({ length: 6 }, (_, i) => `${i}1111111-1111-4111-8111-111111111111`), at = new Date(Date.now() - 86_400_000).toISOString()
const say = (n: number) => { h.db.tables.agent_settings = ids.slice(0, n).map(business_id => ({ business_id, agent_type: 'peer_sharing', enabled: false, updated_at: at, config: { on: true, since: at, group: 'cafe', figures: null, at } })) }
beforeEach(() => { h.db = schemaDb({ industry_benchmarks: [], agent_settings: [], businesses: ids.map(id => ({ id, name: 'x', industry: 'cafe' })), pos_sales: ids.map((business_id, i) => ({ id: business_id, business_id, status: 'completed', total_amount: 100 + i, customer_id: null, created_at: at })) }) })
it('six shops traded and none said yes: nothing is kept', async () => { expect(await (await GET(new Request('http://x'))).json()).toMatchObject({ ok: true, benchmarks_upserted: 0 }); expect(h.db.tables.industry_benchmarks).toEqual([]) })
it('four said yes: still too few', async () => { say(4); expect(await (await GET(new Request('http://x'))).json()).toMatchObject({ benchmarks_upserted: 0 }) })
it('five said yes: those five and not the sixth', async () => { say(5); expect(await (await GET(new Request('http://x'))).json()).toMatchObject({ ok: true }); const r = h.db.tables.industry_benchmarks.find(x => x.metric_name === 'weekly_revenue')!; expect(r).toMatchObject({ sample_size: 5, mean: 102 }) })
