import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'
import { parseRoleRequest, ROLE_TEMPLATES } from './roles'
import { findJobSkill } from '@/lib/aria/skills/registry'
import { isScheduleDueNow } from '@/lib/aria/proactive/schedule'

const h = vi.hoisted(() => ({ db: null as unknown as TestDb, delivered: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => {} }))
vi.mock('@/lib/aria/proactive/channels', () => ({ deliverToOwner: async (a: Record<string, unknown>) => { h.delivered.push(a); return { channels: {} } } }))
vi.mock('@/lib/aria/ask/strategies/skill', () => ({ runJobSkill: async (s: { id: string }) => ({ text: '**End of day** — takings $412.00', figures: [{ key: 'takings_total', label: 'Takings', value: 412, unit: 'AUD' }], rowsRead: {}, unknown: [], proposal: null, _skill: s.id }) }))

const { hireRole } = await import('./hire')
const { runRoleSkill } = await import('@/app/api/cron/standing-jobs-scan/role-skill')

describe('OTHER-AI-45 P4 — named roles from chat', () => {
  it.each([
    ['Hire a closer', 'closer', 'daily_21:00'],
    ['hire me a buyer', 'buyer', 'mon_07:00'],
    ['Set up a roster keeper agent', 'roster_keeper', 'thu_10:00'],
    ['Hire a closer at 10pm', 'closer', 'daily_22:00'],
    ['I want a host agent at 6am', 'host', 'daily_06:00'],
  ])('%s → %s @ %s', (m, id, sched) => {
    const r = parseRoleRequest(m)
    expect(r?.role.id).toBe(id)
    expect(r?.schedule).toBe(sched)
  })
  it.each(['Make the closer shift shorter', 'Who is my best buyer?', 'Should I hire a closer?', 'Set up an agent called Bob', 'Hire more staff for Friday'])('control: %s is not a role', m => {
    expect(parseRoleRequest(m)).toBeNull()
  })
  it('every role runs a real built-in skill and a schedule the scan understands', () => {
    for (const r of ROLE_TEMPLATES) {
      expect(findJobSkill(r.skill)).not.toBeNull()
      // Some instant in the next week is due — the schedule string is one isScheduleDueNow parses.
      const due = Array.from({ length: 7 * 24 }, (_, i) => new Date(Date.UTC(2026, 11, 21, i))).some(d => isScheduleDueNow({ schedule: r.schedule, enabled: true, last_run_at: null }, 'Australia/Melbourne', d))
      expect(due).toBe(true)
    }
  })
})

describe('OTHER-AI-45 P4 — hiring saves one standing job; a run leaves the result and tells the owner', () => {
  beforeEach(() => { h.db = makeTestDb({ aria_user_tasks: [], aria_task_outputs: [], businesses: [{ id: 'b1', slug: 'sip' }] }); h.delivered = [] })

  it('hire → one role_skill job; hiring again moves the hour, never a twin', async () => {
    const closer = ROLE_TEMPLATES[0]
    expect((await hireRole('b1', closer, 'daily_21:00', 'Hire a closer')).ok).toBe(true)
    const again = await hireRole('b1', closer, 'daily_22:00', 'Hire a closer at 10pm')
    expect(again.reply).toMatch(/already on your team/)
    expect(h.db.tables.aria_user_tasks).toHaveLength(1)
    expect(h.db.tables.aria_user_tasks[0]).toMatchObject({ task_prompt: '/close', schedule: 'daily_22:00', spec: { kind: 'role_skill', role: 'closer', skill: 'close' } })
  })
  it('a run saves the skill output as a document, marks the job done and delivers it to the owner once', async () => {
    h.db.tables.aria_user_tasks.push({ id: 'j1', business_id: 'b1', title: 'The Closer', status: 'queued' })
    await runRoleSkill({ id: 'j1', business_id: 'b1', title: 'The Closer', spec: { skill: 'close' } })
    expect(h.db.tables.aria_task_outputs).toHaveLength(1)
    expect(h.db.tables.aria_task_outputs[0]).toMatchObject({ output_kind: 'document', status: 'ready' })
    expect(String(h.db.tables.aria_task_outputs[0].render_html)).toContain('<strong>End of day</strong>')
    expect(h.db.tables.aria_user_tasks[0]).toMatchObject({ status: 'done' })
    expect(h.delivered).toHaveLength(1)
    expect(h.delivered[0]).toMatchObject({ kind: 'job', subjectType: 'job', reason: 'job_done' })
  })
  it('a role whose skill vanished fails honestly — nothing delivered', async () => {
    h.db.tables.aria_user_tasks.push({ id: 'j2', business_id: 'b1', title: 'Ghost', status: 'queued' })
    await runRoleSkill({ id: 'j2', business_id: 'b1', title: 'Ghost', spec: { skill: 'nope' } })
    expect(h.db.tables.aria_user_tasks[0]).toMatchObject({ status: 'failed' })
    expect(h.delivered).toHaveLength(0)
  })
})
