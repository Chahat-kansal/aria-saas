import { beforeEach, describe, expect, it, vi } from 'vitest'

const { sendSMS, executePOSTool } = vi.hoisted(() => ({
  sendSMS: vi.fn(async () => ({ ok: true }) as { ok: boolean; error?: string }),
  executePOSTool: vi.fn(async () => ({ ok: true }) as { ok?: boolean; error?: string }),
}))
let suppressed: unknown[] = []
let denied: { rule_id: string; reason: string } | null = null
vi.mock('@/lib/clicksend', async () => ({ sendSMS, normalisePhone: (await vi.importActual<typeof import('@/lib/phone')>('@/lib/phone')).normalisePhone }))
vi.mock('@/lib/aria-tools', () => ({ executePOSTool }))
// Everything the executor touches; only the opt-out list and the "never" rules have anything to say.
vi.mock('@/lib/supabase-admin', () => {
  const chain = (rows: () => unknown[]): object => new Proxy({}, { get: (_t, k) => k === 'then'
    ? (res: (v: unknown) => void) => res({ data: rows(), error: null })
    : k === 'maybeSingle' || k === 'single' ? async () => ({ data: null, error: null })
    : () => chain(rows) })
  return { supabaseAdmin: { from: (t: string) => chain(() => (t === 'sms_suppression' ? suppressed : [])) } }
})
vi.mock('@/lib/aria/proactive/rules-store', () => ({ denyRuleFor: async () => denied }))
vi.mock('@/lib/aria/hypothesis/outcome-learning', () => ({ onActionExecuted: async () => {} }))

import { draftFromTool, planMessage } from './message-draft'
import { sendStagedMessage } from './send-message'
import { executeAction } from './action-executor'

// One conversation row, with the real claim semantics: the update matches only while the draft is there.
function db(row: { pending_action: unknown; pending_action_expires_at: string | null }) {
  const eqs = (end: object): object => ({ eq: () => eqs(end), ...end })
  return { from: () => ({
    select: () => eqs({ maybeSingle: async () => ({ data: { ...row }, error: null }) }),
    update: (v: object) => eqs({ not: () => ({ select: async () => {
      if (row.pending_action === null) return { data: [], error: null }
      Object.assign(row, v); return { data: [{ id: 'c' }], error: null }
    } }) }),
  }) } as never
}
const staged = (tool: string, input: Record<string, unknown>) => {
  const d = draftFromTool(tool, input)
  if ('error' in d) throw new Error(d.error)
  const plan = planMessage(d.draft)
  return { plan, row: { pending_action: JSON.stringify(plan), pending_action_expires_at: new Date(Date.now() + 60_000).toISOString() } }
}
const email = () => staged('send_email_now', { to: 'sam@milk.com.au', subject: 'Order', body: '<p>Hi Sam,</p><p>20 crates <b>please</b>.</p>' })
beforeEach(() => { sendSMS.mockClear(); executePOSTool.mockClear(); suppressed = []; denied = null; delete process.env.ARIA_ACTIONS_KILL })

describe('a drafted message', () => {
  it('sends the exact words on the card, once', async () => {
    const { plan, row } = email()
    expect(plan.description).toBe('Hi Sam,\n\n20 crates please.')
    const s = db(row)
    expect(await sendStagedMessage(s, 'b', 'u', 'c', String(plan.payload.digest))).toMatchObject({ ok: true })
    expect(executePOSTool).toHaveBeenCalledWith('send_email_now', { to: 'sam@milk.com.au', subject: 'Order', body: '<p>Hi Sam,</p><p>20 crates please.</p>' }, 'b')
    expect(await sendStagedMessage(s, 'b', 'u', 'c', String(plan.payload.digest))).toMatchObject({ ok: false })
    expect(executePOSTool).toHaveBeenCalledTimes(1)
  })
  it('two taps at once still send one', async () => {
    const { plan, row } = email(); const s = db(row); const d = String(plan.payload.digest)
    await Promise.all([sendStagedMessage(s, 'b', 'u', 'c', d), sendStagedMessage(s, 'b', 'u', 'c', d)])
    expect(executePOSTool).toHaveBeenCalledTimes(1)
  })
  it('does not send when the stored draft is not the one on the card', async () => {
    const { plan, row } = email()
    const other = JSON.parse(String(row.pending_action)); other.payload.to = 'someone@else.com'
    row.pending_action = JSON.stringify(other)
    expect(await sendStagedMessage(db(row), 'b', 'u', 'c', String(plan.payload.digest))).toMatchObject({ ok: false })
    expect(executePOSTool).not.toHaveBeenCalled()
    expect(row.pending_action).not.toBeNull() // the newer draft is still there to send from its own card
  })
  it('does not send without a fingerprint, or after it expired', async () => {
    const a = email(); expect(await sendStagedMessage(db(a.row), 'b', 'u', 'c', '')).toMatchObject({ ok: false })
    const b = email(); b.row.pending_action_expires_at = new Date(Date.now() - 1).toISOString()
    expect(await sendStagedMessage(db(b.row), 'b', 'u', 'c', String(b.plan.payload.digest))).toMatchObject({ ok: false })
    expect(executePOSTool).not.toHaveBeenCalled()
  })
  it('never texts a number that opted out, and shows the STOP line of an offer before it is sent', async () => {
    const { plan, row } = staged('send_sms_now', { to: '0412 345 678', message: 'Come in for 20% off lunch today' })
    expect(plan.description).toMatch(/Reply STOP/)
    suppressed = [{ id: 1 }]
    expect(await sendStagedMessage(db(row), 'b', 'u', 'c', String(plan.payload.digest))).toMatchObject({ ok: false })
    expect(sendSMS).not.toHaveBeenCalled()
  })
  it('the kill switch and a "never" rule stop it, and the executor refuses a plan nobody tapped', async () => {
    const a = email(); process.env.ARIA_ACTIONS_KILL = '1'
    expect(await sendStagedMessage(db(a.row), 'b', 'u', 'c', String(a.plan.payload.digest))).toMatchObject({ ok: false })
    delete process.env.ARIA_ACTIONS_KILL; denied = { rule_id: 'r', reason: 'You said never.' }
    const b = email()
    expect(await sendStagedMessage(db(b.row), 'b', 'u', 'c', String(b.plan.payload.digest))).toMatchObject({ ok: false })
    denied = null
    expect(await executeAction(email().plan, 'b', 'u', 'c', 'confirm')).toMatchObject({ ok: false })
    expect(executePOSTool).not.toHaveBeenCalled()
  })
  it('refuses to draft to nobody', () => {
    expect(draftFromTool('send_email_now', { to: 'Sam', subject: 'a', body: 'b' })).toHaveProperty('error')
    expect(draftFromTool('send_email_now', { to: 'a@b.com, c@d.com', subject: 'a', body: 'b' })).toHaveProperty('error')
    expect(draftFromTool('send_sms_now', { to: 'my supplier', message: 'b' })).toHaveProperty('error')
  })
})
