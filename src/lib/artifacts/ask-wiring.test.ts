import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ClassifiedIntent } from '@/lib/aria/ask/intent'
import type { AriaIntent } from '@/lib/aria/ask/aria-intent'

// MIND-1: pinned with one mind OFF (still supported). With it on see ask/pipeline/one-mind-routing.test.ts.
process.env.ARIA_ONE_MIND = 'off'

/**
 * BRAIN-8 P3 — "make me a …" in Ask, driven by running the real stages:
 *   decide() offers the artifact maker (inside the `deliverable` lane) right after a pending
 *   confirmation, never twice, and leaves every other ask where it was; the lane starts the artifact,
 *   answers at once with the sentinel + an `artifact` deliverable, and falls back to its legacy body
 *   when the artifact cannot be started; reopened threads recognise artifact rows; a scheduled
 *   artifact keeps its id.
 */

const classifyIntent = vi.fn()
const classifyAriaIntent = vi.fn()
vi.mock('@/lib/aria/ask/intent', () => ({
  classifyIntent: (...a: unknown[]) => classifyIntent(...a) as unknown,
  detectOutputFormat: () => ({ wants_download: false, wants_chart: false, wants_table: false, wants_comparison: false }),
}))
vi.mock('@/lib/aria/ask/aria-intent', () => ({ classifyAriaIntent: (...a: unknown[]) => classifyAriaIntent(...a) as unknown }))

const startArtifact = vi.fn()
const generateArtifact = vi.fn()
const editArtifact = vi.fn()
const readHead = vi.fn()
const callModel = vi.fn()
const conversation = vi.fn()
vi.mock('@/lib/artifacts/store', async orig => ({ ...(await orig<typeof import('@/lib/artifacts/store')>()), readHead: (...a: unknown[]) => readHead(...a) as unknown }))
vi.mock('@/lib/ai/gateway', async orig => ({ ...(await orig<typeof import('@/lib/ai/gateway')>()), callModel: (...a: unknown[]) => callModel(...a) as unknown }))
vi.mock('@/lib/aria/capabilities', async orig => ({ ...(await orig<typeof import('@/lib/aria/capabilities')>()), capabilityAllowed: async () => true }))
vi.mock('@/lib/supabase-admin', () => {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'is', 'order', 'limit', 'in']) q[m] = () => q
  q.maybeSingle = async () => conversation() as unknown
  return { supabaseAdmin: { from: () => q } }
})
vi.mock('@/lib/artifacts/engine', () => ({
  startArtifact: (...a: unknown[]) => startArtifact(...a) as unknown,
  generateArtifact: (...a: unknown[]) => generateArtifact(...a) as unknown,
  editArtifact: (...a: unknown[]) => editArtifact(...a) as unknown,
}))
const upsertConversation = vi.fn(async () => 'conv-1')
vi.mock('@/lib/aria/ask/pipeline/turn-persistence', async orig => ({
  ...(await orig<typeof import('@/lib/aria/ask/pipeline/turn-persistence')>()),
  upsertConversation: (...a: unknown[]) => (upsertConversation as (...x: unknown[]) => unknown)(...a),
}))
vi.mock('@/lib/aria/ask/pipeline/lane-day-counts', () => ({ checkLaneDayCounts: async (_l: string, _b: string, text: string) => ({ text }) }))
const generateDeliverable = vi.fn()
vi.mock('@/lib/aria/deliverables', async orig => ({
  ...(await orig<typeof import('@/lib/aria/deliverables')>()),
  generateDeliverable: (...a: unknown[]) => generateDeliverable(...a) as unknown,
}))
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { void p } }))

const { understand, decide } = await import('@/lib/aria/ask/pipeline/run-turn')
const { deliverableStrategy } = await import('@/lib/aria/ask/strategies/deliverable')
const { normaliseDeliverable } = await import('@/lib/aria/turn-outputs')
const { readDeliverableSpec } = await import('@/lib/reports/schedule-due')

const INTENT = (o: Partial<ClassifiedIntent> = {}) => ({ type: 'question', complexity: 'simple', confidence: 0.9, ...o }) as ClassifiedIntent
const ARIA = (o: Partial<AriaIntent> = {}) => ({ intent_type: 'general', comparison_period: null, routing_reason: 'r', ...o }) as AriaIntent
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const INPUT = (over: Record<string, any> = {}) => ({ req: new Request('http://localhost/api/aria/ask', { method: 'POST' }), bid: 'ff5055a0-c351-4ada-817a-1804961035f3', userId: 'u1', supabase: {} as never, message: 'hello', conversationId: null, attachments: [], clientMessages: [], noticeRef: null, branchIntent: { mode: 'append' as const }, ...over }) as any

async function lanes(message: string, aria = ARIA(), conversationId: string | null = null) {
  classifyIntent.mockResolvedValue(INTENT())
  classifyAriaIntent.mockResolvedValue(aria)
  const u = await understand(INPUT({ message, conversationId }))
  return { u, c: decide(u, INPUT({ message, conversationId })) }
}

const GROUNDING = { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'test' }, provenance: null } as never

beforeEach(() => { vi.clearAllMocks() })

describe('decide() — the artifact maker is offered, once, and only for document asks', () => {
  it('"make me a menu" goes to the deliverable lane FIRST (before general/main), reason ARTIFACT_REQUEST', async () => {
    const { c } = await lanes('Make me a summer menu for the café')
    expect(c[0]).toMatchObject({ name: 'deliverable' })
    expect(c[0]!.reason).toBe('ARTIFACT_REQUEST=menu')
    expect(c.filter(s => s.name === 'deliverable')).toHaveLength(1)
    expect(c.at(-1)!.name).toBe('main')
  })
  it('never offered twice, even when the legacy classifier also fires (mutation-checked)', async () => {
    const { c } = await lanes('Create a PDF report of this week', ARIA({ intent_type: 'artifact_request' }))
    expect(c.filter(s => s.name === 'deliverable').map(s => s.reason)).toEqual(['ARTIFACT_REQUEST=document/report'])
  })
  it('a pending confirmation still comes first', async () => {
    const { c } = await lanes('yes make me a PDF report', ARIA(), '00000000-0000-4000-8000-000000000001')
    expect(c[0]!.name).toBe('pending_action')
  })
  it('legacy asks are unchanged: a dashboard keeps its own reason; a how-to is not claimed', async () => {
    const dash = await lanes('create a dashboard of my sales', ARIA({ intent_type: 'artifact_request' }))
    expect(dash.c.find(s => s.name === 'deliverable')?.reason).toMatch(/^classifyDeliverableKind=dashboard/)
    const how = await lanes('How do I make a menu?')
    expect(how.c.some(s => s.reason.startsWith('ARTIFACT_REQUEST'))).toBe(false)
  })
})

describe('the deliverable lane — artifact branch', () => {
  it('starts the artifact, runs it after the response, answers at once with the sentinel and an artifact deliverable', async () => {
    startArtifact.mockResolvedValue('11111111-2222-4333-8444-555555555555')
    generateArtifact.mockResolvedValue({})
    const { u, c } = await lanes('Can you make me a slide deck for the bank?')
    const r = await deliverableStrategy({ input: INPUT({ message: 'Can you make me a slide deck for the bank?' }), understanding: u, grounding: GROUNDING, strategy: c[0]! })
    expect(startArtifact).toHaveBeenCalledWith(expect.objectContaining({ kind: 'slides', layout: 'deck', businessId: 'ff5055a0-c351-4ada-817a-1804961035f3' }))
    expect(generateArtifact).toHaveBeenCalledWith('11111111-2222-4333-8444-555555555555', expect.objectContaining({ kind: 'slides' }))
    const body = (r as unknown as { body: Record<string, unknown> }).body
    expect(String(body.response)).toContain('[DELIVERABLE:11111111-2222-4333-8444-555555555555]')
    expect(body.deliverable).toMatchObject({ id: '11111111-2222-4333-8444-555555555555', artifact: true, kind: 'slides' })
    expect(upsertConversation).toHaveBeenCalled()
    expect(generateDeliverable).not.toHaveBeenCalled()
  })
  it('if the artifact cannot be started, the lane falls through to its legacy body (then declines here)', async () => {
    startArtifact.mockRejectedValue(new Error('db down'))
    const { u, c } = await lanes('Make me a PDF report of this week')
    const r = await deliverableStrategy({ input: INPUT({ message: 'Make me a PDF report of this week' }), understanding: u, grounding: GROUNDING, strategy: c[0]! })
    expect(r).toBeNull() // legacy conditions (artifact_request intent) not met → DECLINE, the spine moves on
  })
})

describe('reopened threads and schedules', () => {
  it('an artifact-kind row is recognised as an artifact; a legacy row is not', () => {
    expect(normaliseDeliverable({ id: 'x', output_kind: 'menu', title: 'Menu', render_html: '' })?.artifact).toBe(true)
    expect(normaliseDeliverable({ id: 'x', output_kind: 'dashboard', title: 'D', render_html: '' })?.artifact).toBeUndefined()
  })
  it('a deliverable schedule keeps a uuid artifact_id (and only a uuid)', () => {
    expect(readDeliverableSpec({ task_prompt: 'Menu', output_kind: 'menu', artifact_id: '11111111-2222-4333-8444-555555555555' })?.artifact_id).toBe('11111111-2222-4333-8444-555555555555')
    expect(readDeliverableSpec({ task_prompt: 'Menu', artifact_id: 'drop table' })?.artifact_id).toBeUndefined()
  })
})

describe('SIM-1 — a decision is answered with a tool; words stay the default', () => {
  const Q = 'Is it worth opening earlier on weekdays?'
  const TOOL = 'a0000000-0000-4000-8000-000000000051'
  const run = async (message: string, conversationId: string | null = null) => { const { u, c } = await lanes(message, ARIA(), conversationId); return { c, r: await deliverableStrategy({ input: INPUT({ message, conversationId }), understanding: u, grounding: GROUNDING, strategy: c[0]! }) } }
  it('offered ahead of the planner, the council and the general lane, with words behind it', async () => {
    const { c } = await lanes('Should I raise the price of our house wine?')
    expect(c[0]).toMatchObject({ name: 'deliverable', reason: 'DECISION_TOOL=tool' }); expect(c.at(-1)!.name).toBe('main')
  })
  it('an ordinary question is not touched and makes no extra model call', async () => {
    for (const m of ['What did I take today?', 'Which products should I reorder?', 'How do I add my products?']) expect((await lanes(m)).c.some(x => /DECISION|TOOL_/.test(x.reason))).toBe(false)
    expect(callModel).not.toHaveBeenCalled()
  })
  it('not offered when the owner chose Think, web search or attached something', async () => {
    classifyIntent.mockResolvedValue(INTENT()); classifyAriaIntent.mockResolvedValue(ARIA())
    for (const over of [{ depth: 'think' }, { webMode: true }]) { const i = INPUT({ message: Q, ...over }); expect(decide(await understand(i), i).some(x => x.reason.startsWith('DECISION'))).toBe(false) }
  })
  it('starts the tool in decision mode and says how to get words instead', async () => {
    startArtifact.mockResolvedValue(TOOL); generateArtifact.mockResolvedValue({})
    const { r } = await run(Q)
    expect(generateArtifact).toHaveBeenCalledWith(TOOL, expect.objectContaining({ layout: 'tool_app', decision: true }))
    expect(String((r as unknown as { body: { response: string } }).body.response)).toMatch(/just tell me[\s\S]*\[DELIVERABLE:/)
  })
  it('an unsure one is checked by the cheap tier; "words", or a failed check, declines', async () => {
    const m = 'Should we keep going with the community sponsorship next season?'
    callModel.mockResolvedValue({ ok: true, data: { form: 'words' } }); expect((await run(m)).r).toBeNull()
    callModel.mockRejectedValue(new Error('slow')); expect((await run(m)).r).toBeNull()
    expect(callModel.mock.calls[0]![0]).toMatchObject({ model: 'haiku' }); expect(startArtifact).not.toHaveBeenCalled()
  })
  it('"add a weekend penalty rate" changes the tool in the last reply and reports what happened', async () => {
    conversation.mockReturnValue({ data: { messages: [{ role: 'assistant', content: '[DELIVERABLE:' + TOOL + ']' }] }, error: null })
    readHead.mockResolvedValue({ title: 'Later trade', data_snapshot: { engine: 'tool_app', app: { decision: {} } } })
    editArtifact.mockResolvedValue({ ok: true, outcome: { status: 'ready', versionNo: 2, title: 'Later trade', statusNote: null, spend: { cost_cents: 2 } } })
    const { c, r } = await run('add a weekend penalty rate', '00000000-0000-4000-8000-000000000001')
    expect(c[0]!.reason).toBe('TOOL_CHANGE')
    expect(editArtifact).toHaveBeenCalledWith(expect.objectContaining({ artifactId: TOOL, instruction: 'add a weekend penalty rate' }))
    expect(String((r as unknown as { body: { response: string } }).body.response)).toMatch(/version 2 of "Later trade"/)
    editArtifact.mockResolvedValue({ ok: true, outcome: { status: 'failed', versionNo: 3, title: 'x', statusNote: 'It broke.', spend: { cost_cents: 2 } } })
    expect(String(((await run('add a weekend penalty rate', '00000000-0000-4000-8000-000000000001')).r as unknown as { body: { response: string } }).body.response)).toMatch(/couldn't make that change/)
  })
  it('declines when the last reply was not a tool', async () => {
    conversation.mockReturnValue({ data: { messages: [{ role: 'assistant', content: 'Sales were steady.' }] }, error: null })
    expect((await run('add a weekend penalty rate', '00000000-0000-4000-8000-000000000001')).r).toBeNull(); expect(editArtifact).not.toHaveBeenCalled()
  })
})
