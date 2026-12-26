import { execSync } from 'child_process'
import { readdirSync, readFileSync } from 'fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * MS-OFF-SWITCH — an owner's "off" is off. Each test turns a thing ON through the settings route the owner's screen calls, runs the real job and
 * sees it act (so "nothing happened" cannot be an empty test), then turns it OFF the same way and sees nothing sent, changed or written.
 * The staff switches are in lib/staff/off-switch.test.ts. Mutations O1..O20: docs/aria/RUN-MS-OFF-SWITCH.md.
 */
const h = vi.hoisted(() => ({ sent: [] as string[], said: 'Draft.', chair: null as null | ((p: string) => unknown), done: [] as string[] }))
vi.mock('@/lib/supabase-admin', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { supabaseAdmin: Object.assign(fakeDb, { rpc: async () => ({ data: null, error: null }) }) } })
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@supabase/supabase-js', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { createClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: true }), clientIp: () => 'x', tooManyRequests: () => new Response('', { status: 429 }) }))
vi.mock('@/lib/api/with-error-capture', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: (r: Request, c: unknown, x: unknown) => unknown) => (r: Request, c: unknown) => f(r, c, { supabase: fakeDb, userId: 'u-owner', businessId: 'b1' }) } })
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (to: string) => { h.sent.push('sms ' + to); return { ok: true } } }))
vi.mock('@/lib/external-apis', async o => ({ ...(await o<object>()), sendEmail: async (m: { to: string }) => { h.sent.push('email ' + m.to); return true } }))
vi.mock('@/lib/whatsapp', () => ({ sendWhatsApp: async () => ({ ok: false }) }))
vi.mock('./council-executor', () => ({ executeProposal: async (p: { id: string }) => { h.done.push(p.id); return { success: true, outcome: {} } } }))
vi.mock('@/lib/ai/gateway', async o => ({ ...(await o<object>()), callModel: async (a: { userPrompt?: string }, empty: unknown) => ({ ok: true, data: h.chair ? h.chair(String(a.userPrompt ?? '')) : empty, text: '' }) }))

import { fakeDb, reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { actsAlone, agentSwitch, asSwitch, mergeSwitch, switchedOn } from './switch'
import { BaseAgent } from './base-agent'
import { CLVAgent } from './clv-agent'
import { FlashRevenueAgent } from './flash-revenue-agent'
import { WasteEliminationAgent } from './waste-elimination-agent'
import { SupplierNegotiationAgent } from './supplier-negotiation-agent'
import { runCouncilSession } from './proposal-council'
import { PATCH as settings, GET as settingsGet } from '@/app/api/agents/council/settings/route'
import { POST as posAgent } from '@/app/api/pos/agents/[type]/route'
import { POST as resetMenu } from '@/app/api/agents/menu-engineering/reset/route'
import { GET as autonomyGet, POST as autonomy } from '@/app/api/aria/autonomy/route'
import { GET as reviewsJob } from '@/app/api/cron/reputation-requests/route'
import { GET as councilJob } from '@/app/api/cron/council-session/route'
import { GET as clvJob } from '@/app/api/cron/clv-weekly/route'
import { POST as loyaltyConfig } from '@/app/api/loyalty/config/route'
import { PATCH as branding } from '@/app/api/loyalty/branding/route'
import { PATCH as business } from '@/app/api/settings/business/route'
import { POST as afterSale } from '@/app/api/reviews/auto-request/route'
import { GET as birthdayJob } from '@/app/api/cron/loyalty-birthday/route'
import { GET as winbackJob } from '@/app/api/cron/loyalty-winback/route'
import { GET as expiryJob } from '@/app/api/cron/loyalty-expiry/route'

vi.setConfig({ testTimeout: 60_000 })
type J = Record<string, any>
const NOW = new Date('2027-02-10T01:00:00Z'), ago = (d: number) => new Date(+NOW - d * 86_400_000).toISOString()
const hit = async (f: unknown, method: string, body?: J, params: J = {}) => { const r = await (f as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/x', { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), { params }); return { status: r.status, j: await r.json() as J } }
const patch = async (agent_type: string, x: J) => { const r = await hit(settings, 'PATCH', { agent_type, ...x }); expect(r.status, JSON.stringify(r.j)).toBe(200) }
const press = (agent_type: string, enabled: boolean) => patch(agent_type, { config: { enabled } })   // exactly what the button on the Agents page sends
const row = (t: string) => rowsOf('agent_settings').find(r => r.agent_type === t) as J | undefined
const agent = (type: string, x: J = {}) => rowsOf('agent_settings').push({ business_id: 'b1', agent_type: type, enabled: true, mode: 'suggest', config: {}, ...x })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW }); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async () => { throw new Error('no network') }); process.env.ANTHROPIC_API_KEY = 'x'
  h.sent = []; h.done = []; h.chair = null
  const P = BaseAgent.prototype as unknown as J; P.claudeReason = async () => h.said; P.claudeStructured = async () => null
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', industry: 'cafe', google_place_id: 'gp', loyalty_points_expiry_months: null, review_request_min_spend_cents: 100, timezone: 'Australia/Melbourne' }],
    business_subscriptions: [{ business_id: 'b1', status: 'active' }],
    pos_customers: [{ id: 'c1', business_id: 'b1', name: 'Dot Fox', phone: '0400000001', email: 'dot@example.com', marketing_consent: true, birthday: '1990-02-10', last_visit_at: ago(500), points_balance: 80, deleted_at: null }],
    pos_sales: [{ id: 's1', business_id: 'b1', customer_id: 'c1', total_amount: 40, status: 'completed', created_at: ago(0.5) }],
  })
})

describe('the switch', () => {
  it('is off if either place says off, on otherwise, and off when it cannot be read', async () => {
    expect([null, {}, { enabled: null, config: {} }, { enabled: true, config: { enabled: true } }].map(switchedOn)).toEqual([true, true, true, true])
    expect([{ enabled: false }, { enabled: false, config: { enabled: true } }, { enabled: true, config: { enabled: false } }, { config: { enabled: false } }].map(switchedOn)).toEqual([false, false, false, false])
    agent('clv', { mode: 'auto', config: { mode: 'auto' } }); expect(await agentSwitch('b1', 'clv')).toMatchObject({ on: true, known: true }); expect(await agentSwitch('b2', 'clv')).toMatchObject({ on: true, config: {} })
    state.fail = t => (t === 'agent_settings' ? 'down' : null); const s = await agentSwitch('b1', 'clv'); expect(s).toMatchObject({ on: false, known: false }); expect(actsAlone(s)).toBe(false); state.fail = null
  })
  it('acting alone needs the agent’s own setting and the shop-wide one', () => {
    const s = (mode: string | null, config: J, enabled = true) => actsAlone(asSwitch({ enabled, mode, config }))
    expect(s('auto', { mode: 'auto' })).toBe(true); expect([s('suggest', { mode: 'auto' }), s('copilot', { mode: 'auto' }), s(null, { mode: 'auto' }), s('auto', {}), s('auto', { mode: 'auto' }, false), s('auto', { mode: 'auto', enabled: false })]).toEqual([false, false, false, false, false, false])
    expect(actsAlone(asSwitch({ mode: 'auto', config: { response_mode: 'auto' } }), 'response_mode')).toBe(true)
  })
  it('a save that says nothing about on or off changes neither', () => {
    expect(mergeSwitch({ config: { enabled: false, a: 1 } }, { config: { b: 2 } })).toEqual({ config: { enabled: false, a: 1, b: 2 } }); expect(mergeSwitch(null, { enabled: true })).toEqual({ enabled: true, config: { enabled: true } })
  })
})

describe('the settings routes write both places, and nothing off comes on by itself', () => {
  it('the button on the Agents page, and what the page shows after a reload', async () => {
    await press('clv', false); expect(row('clv')).toMatchObject({ enabled: false, config: { enabled: false } }); expect((await hit(settingsGet, 'GET')).j).toMatchObject({ settings: null, off: ['clv'] })
    await press('clv', true); expect(row('clv')).toMatchObject({ enabled: true, config: { enabled: true } }); expect((await hit(settingsGet, 'GET')).j.off).toEqual([])
  })
  it('an old "off", kept in one place only, survives every other save', async () => {
    agent('clv', { config: { enabled: false, sms_gap_days: 3 } }); await patch('clv', { config: { sms_gap_days: 9 } }); await patch('clv', { mode: 'suggest' }); expect(row('clv')!.config).toEqual({ enabled: false, sms_gap_days: 9 }); expect((await agentSwitch('b1', 'clv')).on).toBe(false)
    agent('pricing', { config: { enabled: false } }); expect((await hit(posAgent, 'POST', { action: 'update_settings', config: { x: 1 } }, { type: 'pricing' })).status).toBe(200); expect(row('pricing')!.config).toEqual({ enabled: false, x: 1 })
    expect((await hit(posAgent, 'POST', { action: 'update_settings', enabled: false }, { type: 'reorder' })).status).toBe(200); expect(row('reorder')).toMatchObject({ enabled: false, config: { enabled: false } })
    agent('menu_engineering', { config: { enabled: false, learned_weights: {} } }); state.may_delete = ['product_performance_scores', 'menu_engineering_actions']; await hit(resetMenu, 'POST', { business_id: 'b1' }); expect(row('menu_engineering')!.config).toEqual({ enabled: false })
  })
  it('a read that fails saves nothing over it', async () => {
    agent('clv', { config: { enabled: false } }); state.fail = (t, op) => (t === 'agent_settings' && op === 'select' ? 'down' : null)
    expect((await hit(settings, 'PATCH', { agent_type: 'clv', config: { a: 1 } })).status).toBe(500); expect((await hit(posAgent, 'POST', { action: 'update_settings', config: { a: 1 } }, { type: 'clv' })).status).toBe(500); expect(row('clv')!.config).toEqual({ enabled: false })
  })
})

/** The rows any job may have written, so "nothing" means nothing. */
const wrote = () => state.log.filter(l => l.op !== 'select' && !['agent_settings', 'agent_runs', 'agent_council_sessions'].includes(l.table)).map(l => `${l.table} ${l.op}`)
const quiet = async (run: () => Promise<unknown>) => { h.sent = []; h.done = []; state.log.length = 0; await run(); expect(h.sent).toEqual([]); expect(h.done).toEqual([]); expect(wrote()).toEqual([]) }

describe('review requests every day', () => {
  const run = () => hit(reviewsJob, 'GET')
  it('go out while on, and not at all once the owner presses off, or pressed it before this was fixed', async () => {
    await run(); expect(h.sent).toEqual(['sms 0400000001']); expect(rowsOf('review_requests')).toHaveLength(1)
    rowsOf('review_requests').length = 0; await press('reputation_defence', false); await quiet(run)
    rowsOf('agent_settings').length = 0; agent('reputation_defence', { config: { enabled: false } }); await quiet(run)      // only the place no agent read
  })
  it('do not go out when the switch cannot be read', async () => { state.fail = t => (t === 'agent_settings' ? 'down' : null); await quiet(run); state.fail = null })
})

describe('personal offers by predicted value', () => {
  const many = () => { rowsOf('pos_sales').length = 0; for (let i = 0; i < 12; i++) rowsOf('pos_sales').push({ id: 'v' + i, business_id: 'b1', customer_id: 'c1', total_amount: 90, status: 'completed', created_at: ago(70 + i * 7) }); Object.assign(rowsOf('pos_customers')[0], { created_at: ago(400), last_visit: ago(70) }) }
  const P = BaseAgent.prototype as unknown as J, texts = () => { P.claudeStructured = async () => ({ messages: [{ customer_id: 'c1', message: 'Come back' }] }) }
  it('are texted only in Auto in both places; shop-wide Suggest, or off, stops them', async () => {
    many(); texts(); agent('clv', { mode: 'auto', config: { mode: 'auto' } }); await new CLVAgent(fakeDb as never).run('b1'); expect(h.sent, 'the control: it does text in Auto').toHaveLength(1)
    const again = () => { rowsOf('customer_clv_scores').length = 0; h.sent = [] }
    again(); expect((await hit(autonomy, 'POST', { mode: 'suggest' })).status).toBe(200); expect(row('clv')).toMatchObject({ mode: 'suggest', config: { mode: 'auto' } }); await hit(clvJob, 'GET'); expect(h.sent).toEqual([])
    again(); Object.assign(row('clv')!, { mode: 'auto' }); await press('clv', false); await quiet(() => hit(clvJob, 'GET'))
  })
})

describe('quiet-time offers', () => {
  it('Auto acts, shop-wide Suggest only proposes, off does nothing', async () => {
    const acted = vi.spyOn(FlashRevenueAgent.prototype as unknown as J, 'executeIntervention' as never).mockImplementation((async () => 1) as never)
    vi.spyOn(FlashRevenueAgent.prototype as unknown as J, 'checkQuietDay' as never).mockImplementation((async () => ({ type: 'quiet_day', data: {}, severity: 1 })) as never)
    ;(BaseAgent.prototype as unknown as J).claudeStructured = async () => ({ intervention_type: 'sms_offer', target_segment: 'all', channel: 'sms', message_text: 'Hi', discount_pct: 10, product_ids: [], reasoning: 'Slow', expected_lift_pct: 5, duration_minutes: 60 })
    const go = async () => { rowsOf('flash_interventions').length = 0; await new FlashRevenueAgent(fakeDb as never).run('b1') }
    agent('flash_revenue', { mode: 'auto', config: { mode: 'auto', enabled_triggers: ['quiet_day'] } }); await go(); expect(acted, 'the control').toHaveBeenCalledTimes(1)
    await hit(autonomy, 'POST', { mode: 'copilot' }); await go(); expect(acted).toHaveBeenCalledTimes(1); expect(rowsOf('aria_autopilot_actions').at(-1)).toMatchObject({ status: 'pending' })
    await press('flash_revenue', false); rowsOf('flash_interventions').length = 0; await quiet(() => new FlashRevenueAgent(fakeDb as never).run('b1')); expect(acted).toHaveBeenCalledTimes(1); acted.mockRestore()
  })
})

describe('the agents’ own meeting', () => {
  const night = async () => { rowsOf('agent_council_sessions').length = 0; rowsOf('agent_council_proposals').length = 0; await hit(councilJob, 'GET') }
  afterEach(() => vi.restoreAllMocks())
  const ran = () => { const r: string[] = []; const spies = [CLVAgent, FlashRevenueAgent, SupplierNegotiationAgent, WasteEliminationAgent].map(A => vi.spyOn(A.prototype, 'run').mockImplementation(async function (this: BaseAgent) { r.push((this as unknown as { type: string }).type); return { decisions: r.length === 1 ? [{ id: 'd1', business_id: 'b1', agent_type: 'clv', decision_data: { title: 'Text Dot' }, reasoning: 'x', confidence_score: .9, projected_impact_cents: 90000, status: 'pending' }] as never : [], errors: [], duration_ms: 1 } })); return { r, end: () => spies.forEach(s => s.mockRestore()) } }
  it('leaves out an agent that is off in either place, or cannot be read', async () => {
    const a = ran(); await night(); expect(a.r).toContain('clv'); a.r.length = 0
    await press('clv', false); agent('waste_elimination', { config: { enabled: false } }); await night(); expect(a.r).not.toContain('clv'); expect(a.r).not.toContain('waste_elimination'); expect(a.r).toContain('flash_revenue'); a.r.length = 0
    state.fail = t => (t === 'agent_settings' ? 'down' : null); await runCouncilSession('b1').catch(() => null); expect(a.r).toEqual([]); state.fail = null; a.end()
  })
  it('carries a proposal out only in Auto; shop-wide Suggest waits, and off does not meet', async () => {
    const a = ran()
    // The chair approves after the proposals are saved, and STEP 9 looks at the copy from before, so in real life Auto has never carried one out
    // (RUN-MS-OFF-SWITCH.md, "Found"). That is left alone. Saved as already approved, the gate itself can be tested.
    await patch('council', { mode: 'auto' }); h.chair = () => ({ decisions: rowsOf('agent_council_proposals').map(p => ({ proposal_id: p.id, decision: 'approved', reasoning: 'ok' })), plan_narrative: 'x' })
    await night(); expect(rowsOf('agent_council_proposals')[0].council_decision).toBe('approved'); expect(h.done, 'as it is today').toEqual([])
    state.fail = (t, op, rows) => { if (t === 'agent_council_proposals' && op === 'insert') (rows as J[]).forEach(r => { r.council_decision = 'approved' }); return null }
    a.r.length = 0; await night(); expect(h.done.length, 'the control: Auto carries it out').toBeGreaterThan(0)
    await hit(autonomy, 'POST', { mode: 'suggest' }); expect(row('council')!.mode).toBe('suggest'); h.done = []; a.r.length = 0; await night(); expect(h.done).toEqual([])
    await press('council', false); a.r.length = 0; await night(); expect(a.r).toEqual([]); expect(rowsOf('agent_council_sessions')).toHaveLength(0); a.end()
  })
})

describe('one place to ask', () => {
  it('no agent, timed job or send reads the on or off of an agent for itself', () => {
    const own = execSync("grep -rlE 'agent_settings' src/lib/agents src/app/api/cron src/app/api/agents --include=*.ts").toString().trim().split('\n').filter(f => !f.includes('.test.') && f !== 'src/lib/agents/switch.ts')
    // [task] only picks which shops to visit; each agent then asks for itself. The other two show a page or save the setting.
    const SEEN = ['src/app/api/cron/[task]/route.ts', 'src/app/api/agents/flash-revenue/route.ts', 'src/app/api/agents/council/settings/route.ts']
    expect(own.filter(f => !SEEN.includes(f) && /select\([^)]*enabled/.test(readFileSync(f, 'utf8')))).toEqual([])
    const agents = readdirSync('src/lib/agents').filter(f => f.endsWith('-agent.ts') && f !== 'base-agent.ts'); expect(agents.length).toBeGreaterThan(12)
    expect(agents.filter(f => { const t = readFileSync('src/lib/agents/' + f, 'utf8'), run = t.slice(t.indexOf('async run(')); return !/\.enabled/.test(run.slice(0, 1200)) })).toEqual([])
  })
})
describe('jobs that never asked', () => {
  it('supplier negotiation and the end-of-day stock check do nothing once off', async () => {
    rowsOf('prep_predictions').push({ id: 'p1', business_id: 'b1', product_id: 'x', prediction_date: '2027-02-10', predicted_units: 5, actual_units_sold: null }); rowsOf('supplier_invoices').push({ id: 'i', business_id: 'b1', supplier_name: 'Milk Co', invoice_date: '2027-01-05', total: 900 })
    const waste = () => new WasteEliminationAgent(fakeDb as never).runEndOfDay('b1'); await waste(); expect(rowsOf('prep_predictions')[0].actual_units_sold).not.toBeNull(); rowsOf('prep_predictions')[0].actual_units_sold = null
    await press('waste_elimination', false); await press('supplier_negotiation', false); await quiet(waste); state.log.length = 0; await quiet(() => new SupplierNegotiationAgent(fakeDb as never).run('b1')); expect(state.log.map(l => l.table)).toEqual(['agent_settings'])
  })
})

describe('the loyalty and review switches', () => {
  it('birthday rewards', async () => {
    const run = () => hit(birthdayJob, 'GET'); await hit(loyaltyConfig, 'POST', { program_type: 'points', birthday_enabled: true, birthday_reward_points: 50 }); await run(); expect(h.sent).toHaveLength(1); expect(rowsOf('pos_loyalty_transactions')).toHaveLength(1)
    rowsOf('loyalty_lifecycle_log').length = 0; await hit(loyaltyConfig, 'POST', { birthday_enabled: false }); await quiet(run)
  })
  it('win-back rewards', async () => {
    const run = () => hit(winbackJob, 'GET'); rowsOf('pos_sales')[0].created_at = ago(200)
    await hit(loyaltyConfig, 'POST', { program_type: 'points', winback_enabled: true, winback_after_days: 30, winback_reward_text: 'A coffee on us.', winback_reward_points: 20 }); await run(); expect(h.sent).toHaveLength(1)
    rowsOf('loyalty_lifecycle_log').length = 0; await hit(loyaltyConfig, 'POST', { winback_enabled: false }); await quiet(run)
  })
  it('points running out: months 0 is never, and so is "0 = never" where the months were not set', async () => {
    const run = () => hit(expiryJob, 'GET'), pts = () => rowsOf('pos_customers')[0].points_balance; await run(); expect(pts()).toBe(0)
    rowsOf('pos_customers')[0].points_balance = 80; await hit(branding, 'PATCH', { loyalty_points_expiry_months: 0 }); await quiet(run); expect(pts()).toBe(80)
    rowsOf('businesses')[0].loyalty_points_expiry_months = null; await hit(loyaltyConfig, 'POST', { points_expiry_days: 0 }); await quiet(run); expect(pts()).toBe(80)
    state.fail = t => (t === 'pos_loyalty_config' ? 'down' : null); await quiet(run); state.fail = null; expect(pts()).toBe(80)
    await hit(branding, 'PATCH', { loyalty_points_expiry_months: 6 }); await run(); expect(pts()).toBe(0)                                                                                             // the months they set still count
  })
  it('a review request after a sale', async () => {
    const run = () => hit(afterSale, 'POST', { sale_id: 's1', business_id: 'b1' }); await hit(business, 'PATCH', { review_auto_request_enabled: true }); await run(); expect(h.sent).toHaveLength(1)
    rowsOf('review_request_log').length = 0; await hit(business, 'PATCH', { review_auto_request_enabled: false }); await quiet(run)
  })
})

describe('the shop-wide setting', () => {
  it('cannot be set to Auto, reaches every agent’s row, and says when there is nothing to save to', async () => {
    expect((await hit(autonomy, 'POST', { mode: 'suggest' })).status).toBe(409); agent('clv', { mode: 'auto' }); agent('council', { mode: 'auto' })
    expect((await hit(autonomy, 'POST', { mode: 'auto' })).status).toBe(400); expect(row('clv')!.mode).toBe('auto'); await hit(autonomy, 'POST', { mode: 'copilot' }); expect(rowsOf('agent_settings').map(r => r.mode)).toEqual(['copilot', 'copilot']); expect((await hit(autonomyGet, 'GET')).j.mode).toBe('copilot')
  })
  it('KNOWN GAP, listed for the founder: the daily review requests are not stopped by it', async () => { agent('reputation_defence', { mode: 'suggest' }); await hit(autonomy, 'POST', { mode: 'suggest' }); await hit(reviewsJob, 'GET'); expect(h.sent).toHaveLength(1) })
})
