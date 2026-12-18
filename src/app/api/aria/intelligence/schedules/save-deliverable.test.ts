import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-2 phase 2 — "Schedule this" on a deliverable must actually save.
//
// The bodies below are copied from the two surfaces that send them
// (src/components/ask-aria-ax/rooms/MadeForYouRoom.tsx and the classic Ask page). Before this
// sprint the route answered 400 'name required' to both: they send `label`, it read `name`.
// The live table held one schedule, from June, and none for a deliverable.
//
// MUTATION CHECK: in route.ts change `(body.name ?? body.label ?? '')` back to `(body.name ?? '')`
// and the first two tests go red.

const inserted: Record<string, unknown>[] = []
const admin = {
  from: vi.fn(() => ({
    insert: (row: Record<string, unknown>) => {
      inserted.push(row)
      return { select: () => ({ single: async () => ({ data: { id: 's1', ...row }, error: null }) }) }
    },
  })),
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: admin }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({}) }))
vi.mock('@/lib/track-usage', () => ({ trackUsage: vi.fn() }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: unknown) => fn,
}))

async function post(body: unknown): Promise<Response> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request, c: unknown, b: unknown) => Promise<Response>
  return call(new Request('http://aria.test/api/aria/intelligence/schedules', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), {}, { businessId: 'b1', userId: 'u1', supabase: {} })
}

beforeEach(() => { inserted.length = 0; admin.from.mockClear() })

describe('POST /api/aria/intelligence/schedules', () => {
  it('saves what the Made-for-you room sends', async () => {
    const res = await post({
      label: 'Top products this week',
      report_type: 'deliverable',
      frequency: 'weekly',
      recipients: ['owner@example.com'],
      deliverable_spec: { task_prompt: 'Top products this week', output_kind: 'ranked_list' },
    })
    expect(res.status).toBe(200)
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toMatchObject({
      business_id: 'b1',
      name: 'Top products this week',
      report_type: 'deliverable',
      frequency: 'weekly',
      send_at_hour: 18,
      recipients: ['owner@example.com'],
      deliverable_spec: { task_prompt: 'Top products this week', output_kind: 'ranked_list' },
    })
  })

  it('saves what the classic Ask page sends (daily)', async () => {
    const res = await post({
      label: 'Business Overview Dashboard',
      report_type: 'deliverable',
      frequency: 'daily',
      recipients: ['owner@example.com'],
      deliverable_spec: { task_prompt: 'Business Overview Dashboard', output_kind: 'dashboard' },
    })
    expect(res.status).toBe(200)
    expect(inserted[0]).toMatchObject({ name: 'Business Overview Dashboard', frequency: 'daily' })
  })

  it('the Intelligence page body is stored exactly as before — no new columns written', async () => {
    const res = await post({
      name: 'Evening summary', report_type: 'daily_summary', send_at_hour: 18,
      send_on_days: [1, 2, 3, 4, 5], recipients: ['owner@example.com'],
    })
    expect(res.status).toBe(200)
    expect(inserted[0]).toEqual({
      business_id: 'b1', name: 'Evening summary', report_type: 'daily_summary',
      send_at_hour: 18, send_on_days: [1, 2, 3, 4, 5], recipients: ['owner@example.com'],
    })
  })

  it('refuses a deliverable with no task instead of storing a schedule that can never send', async () => {
    const res = await post({
      label: 'Something', report_type: 'deliverable', recipients: ['owner@example.com'],
    })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('deliverable_spec.task_prompt required')
    expect(inserted).toHaveLength(0)
  })

  it('still answers "name required" when there is neither a name nor a label', async () => {
    const res = await post({ report_type: 'daily_summary', recipients: ['owner@example.com'] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('name required')
  })

  it('a frequency the senders do not understand is not stored (the column default applies)', async () => {
    await post({
      label: 'X', report_type: 'deliverable', frequency: 'hourly', recipients: ['o@example.com'],
      deliverable_spec: { task_prompt: 'X' },
    })
    expect(inserted[0]).not.toHaveProperty('frequency')
  })
})
