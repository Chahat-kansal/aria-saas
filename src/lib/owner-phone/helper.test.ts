import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: 'Sip' }, error: null }) }) }) }) } }))
const model = vi.fn(); vi.mock('@/lib/ai/gateway', () => ({ callModel: (...a: unknown[]) => model(...a) }))
const made = vi.fn(async () => 'd1'); vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: (...a: unknown[]) => (made as unknown as (...x: unknown[]) => Promise<string>)(...a) }))
import type { Item, Snapshot } from '@/lib/errands/guard'
import { addressOf, handOverEmail, others, sendApprovedReply } from '@/lib/aria/proactive/email-handover'
import { ASK_OWNER, fit, intro, talkRow, talkTurn } from '@/lib/voice/telephony/outbound-talk'
import { parse, planPrompt, readStep, together } from './do-it'
import { missed, readBook } from './helper-store'
import { gateAt, type PilotMove } from './pilot'
import { pilot, type Look } from './pilot-run'
import type { Surface } from './surface'
import { asGoal, didWords, findShown, fromLesson, hasDetails, keep, lessonIn, readName, readShown, shown, type Lesson, type Shown } from './teach'
import { answered, ENOUGH, giveTrust, readTrust, trustKey, type Trusted } from './trust'

const item = (p: Partial<Item>): Item => ({ n: 0, tag: 'button', type: '', text: '', href: '', name: '', value: '', form: '', search: false, ...p })
const page = (items: Partial<Item>[], path = '/dashboard/staff'): Snapshot => ({ url: 'https://ariaos.site' + path, title: 'T', text: '', items: items.map((i, n) => item({ n, ...i })) })

describe('ARIA-PHONE-9 · trust', () => {
  const at = 'https://ariaos.site/dashboard/staff/roster'
  it.each(['Publish roster', 'Confirm', 'Submit', 'Finish count', 'Approve leave'])('%s can be earned', w => expect(trustKey(at, w)).toBeTruthy())
  it.each(['Pay now', 'Place order', 'Send to 42 customers', 'Send', 'Delete', 'Text Priya', 'Email receipt', 'Refund', 'Publish to everyone', 'Launch campaign', 'Confirm $90', 'Cancel booking', 'Sign out', 'Save password'])('%s never', w => expect(trustKey(at, w)).toBeNull())
  it('nor on a page about money, customers, permissions or Decisions, nor outside Aria', () => { for (const p of ['/dashboard/billing', '/dashboard/marketing/x', '/dashboard/staff/payroll', '/dashboard/settings/capabilities', '/owner/sip/decisions', '/dashboard/inbox', '/dashboard/suppliers', '/pos', '/']) expect(trustKey(p, 'Confirm'), p).toBeNull() })
  it('the same button counts for every week', () => expect(trustKey('/dashboard/staff/roster/2027-01-04', 'Publish')).toBe(trustKey('/dashboard/staff/roster/9f1', 'Publish')))
  it('three yeses earn it, one no takes it back', () => {
    const k = trustKey(at, 'Publish roster')!; let l: Trusted[] = []
    l = answered(l, k, true); l = answered(l, k, true); expect(giveTrust(l, k, true)).toBeNull()
    l = answered(l, k, true); expect(l[0].n).toBe(ENOUGH); expect(l[0].always).toBe(false); l = giveTrust(l, k, true)!; expect(l[0].always).toBe(true)
    l = answered(l, k, true); expect(l[0].always).toBe(true); expect(answered(l, k, false)).toEqual([])
  })
  it('a stored row cannot hand out what was never earned', () => { const k = trustKey(at, 'Publish roster')!; expect(readTrust([{ key: k, n: 1, always: true }])[0].always).toBe(false); expect(readTrust([{ key: 'dashboard/staff|pay now', n: 9, always: true }, { key: 'dashboard/billing|confirm', n: 9, always: true }, null])).toEqual([]) })
})
describe('how much rope', () => {
  const go: PilotMove = { do: 'click', n: 0 }
  it('look only changes nothing', () => { expect(gateAt('look', go, page([{ text: 'Save' }]), 'aria').is).toBe('no'); expect(gateAt('look', { do: 'type', n: 0, text: 'x', enter: false }, page([{ tag: 'input', name: 'Name' }]), 'aria').is).toBe('no'); expect(gateAt('look', go, page([{ text: 'Next week' }]), 'aria').is).toBe('go'); expect(gateAt('look', go, page([{ text: 'Send' }]), 'aria').is).toBe('no') })
  it('careful asks at every button and never loosens anything', () => { expect(gateAt('careful', go, page([{ text: 'Save' }]), 'aria').is).toBe('ask'); expect(gateAt('careful', go, page([{ text: 'Pay now' }]), 'aria').is).toBe('his'); expect(gateAt('usual', go, page([{ text: 'Save' }]), 'aria').is).toBe('go') })
})

const LESSON: Shown[] = [
  { at: '/dashboard/staff', do: 'click', tag: 'button', text: 'New shift', name: '', value: '', nth: 0, of: 1 },
  { at: '/dashboard/staff', do: 'type', tag: 'input', text: '', name: 'Start', value: '9:00', nth: 0, of: 1 },
  { at: '/dashboard/staff/roster', do: 'click', tag: 'button', text: 'Publish', name: '', value: '', nth: 0, of: 1 },
]
const lesson: Lesson = { id: '1', name: 'Monday roster', steps: LESSON, at: '' }
describe('show her once', () => {
  it('keeps the words, which of several, and never what is private', () => {
    expect(shown(page([{ text: 'Edit' }, { text: 'Edit' }]), 1, 'click')).toMatchObject({ text: 'Edit', nth: 1, of: 2 })
    expect(shown(page([{ tag: 'input', type: 'password', name: 'PIN' }]), 0, 'type', 'hunter2')).toMatchObject({ do: 'his', value: '' })
    expect(shown(page([{ tag: 'input', name: 'Notes' }]), 0, 'type', '4111 1111 1111 1111')).toMatchObject({ do: 'his', value: '' })
    expect(shown(page([{ text: 'Pay' }], '/pos'), 0, 'click')).toBeNull()
    expect(readShown([{ at: '/dashboard', do: 'type', tag: 'input', name: 'Card number', value: '1', text: '' }, { at: '/pos', do: 'click', tag: 'button', text: 'x' }])).toEqual([expect.objectContaining({ do: 'his', value: '' })])
  })
  it('a box corrected is one step, a button pressed twice is two', () => { const a = LESSON[1], b = { ...a, value: '10:00' }; expect(keep(keep([], a), b)).toEqual([b]); expect(keep(keep([], LESSON[0]), LESSON[0])).toHaveLength(2) })
  it('finds it again though the figure on it moved, and never guesses between two', () => { const x = { ...LESSON[0], text: 'Orders 3' }; expect(findShown(page([{ text: 'Orders 12' }]).items, x)?.n).toBe(0); expect(findShown(page([{ text: 'Publish' }, { text: 'Publish' }]).items, LESSON[2])).toBeNull() })
  it('is known by its name, with what is different', () => { expect(lessonIn('do the Monday roster', [lesson])).toMatchObject({ change: '' }); expect(lessonIn('Aria, run Monday roster but start at ten', [lesson])?.change).toBe('start at ten'); expect(lessonIn('what is the Monday roster', [lesson])).toBeNull(); expect(readName('Call it the Monday roster.')).toBe('Monday roster'); expect(hasDetails(lesson)).toBe(true); expect(asGoal(lesson, 'start at ten')).toContain('THIS TIME: start at ten') })
  const look = (p: Snapshot, did: string[] = []): Look => ({ goal: '', where: 'aria', page: p, did, left: 9 })
  it('repeats the steps with no model at all', async () => {
    const other = vi.fn(), t = fromLesson(lesson, other)
    expect((await t(look(page([], '/dashboard'))))?.move).toEqual({ do: 'go', page: '/dashboard/staff' })
    expect((await t(look(page([{ text: 'New shift' }]))))?.move).toEqual({ do: 'click', n: 0 })
    expect((await t(look(page([{ text: 'x' }, { tag: 'input', name: 'Start' }]))))?.move).toMatchObject({ do: 'type', n: 1, text: '9:00' })
    expect((await t(look(page([{ text: 'Publish' }], '/dashboard/staff/roster'))))?.move).toEqual({ do: 'click', n: 0 })
    expect((await t(look(page([]))))?.move).toMatchObject({ do: 'done' }); expect(other).not.toHaveBeenCalled()
  })
  it('when a button has gone, the rest is worked out from what he showed her', async () => {
    const other = vi.fn(async (_l: Look) => ({ move: null, note: '' })), t = fromLesson({ ...lesson, steps: [LESSON[0]] }, other)
    expect((await t(look(page([{ text: 'x' }]))))?.move).toEqual({ do: 'wait' }); expect((await t(look(page([{ text: 'x' }]))))?.move).toEqual({ do: 'scroll', top: true }); for (let i = 0; i < 3; i++) expect((await t(look(page([{ text: 'x' }]))))?.move).toEqual({ do: 'scroll' }); await t(look(page([{ text: 'x' }])))
    expect(other).toHaveBeenCalledOnce(); expect(other.mock.calls[0][0].goal).toContain('Monday roster')
  })
  it('a lesson passes the same gate: he is asked, and a trusted button is not', async () => {
    const run = async (trusted: boolean, words = 'Publish') => { const log: string[] = [], surface = { read: async () => page([{ text: 'Publish' }], '/dashboard/staff/roster'), spot: async () => null, words: async () => words, press: async (_n: number, sure?: boolean) => { log.push('press' + (sure ? ' sure' : '')); return null } } as unknown as Surface
      await pilot({ goal: 'g', where: 'aria', surface, body: { to: async () => undefined, hit: () => undefined, note: () => undefined }, talk: { ask: async () => { log.push('ask'); return 'yes' }, his: async () => 'no', tell: async () => 'no' }, on: () => true, think: fromLesson({ ...lesson, steps: [LESSON[2]] }, async () => null), trusted: () => trusted, said: (_u, w, y) => { log.push('said ' + w + ' ' + y) } }); return log }
    expect(await run(false)).toEqual(['ask', 'said Publish true', 'press sure']); expect(await run(true)).toEqual(['press'])
    // the button reads differently by the time she would press it: trust was for the old words
    expect((await run(true, 'Publish and pay'))[0]).toBe('ask')
  })
})
describe('what is said', () => {
  it.each([['let me show you', { do: 'teach', name: '' }], ['Let me show you how to do the Monday roster', { do: 'teach', name: 'Monday roster' }], ['catch me up', { do: 'missed' }], ['what did I miss?', { do: 'missed' }], ['Never send campaigns on Sundays', { do: 'rule', sentence: 'Never send campaigns on Sundays' }]])('%s', (t, s) => expect(parse(t)?.steps).toEqual([s]))
  it('ordinary talk is not taken for one', () => { for (const t of ['never mind', 'watch the shop', 'always']) expect(String(parse(t)?.steps[0]?.do), t).not.toMatch(/rule|teach/) })
  it('steps from a model are whole or dropped', () => { expect(readStep({ do: 'ring', to: 'Bidfood' })).toBeNull(); expect(together(readStep({ do: 'ring', to: 'Bidfood', script: 'Where is it?' })!)).toBe(true); expect(planPrompt({ shop: 'a', place: '', now: '', canErrand: true, lessons: ['Monday roster'] })).toContain('"Monday roster"') })
  it('what he missed is only what is on record, and a part that could not be read is said', () => { expect(missed({ waiting: [{ title: 'Approve leave' }], done: [{ title: 'Stock report', failed: false }], did: [] })).toBe('One thing is waiting for you: Approve leave. In the last day I finished Stock report.'); expect(missed({ waiting: null, done: null, did: null })).toMatch(/couldn’t read what is waiting.*couldn’t read my background jobs/) })
  it('a step reads as he would say it', () => { expect(didWords('type “Name e.g. Happy Hour 20% off” = Winter')).toBe('Set “Name” to “Winter”'); expect(didWords('click “Save”')).toBe('Pressed “Save”'); expect(didWords('opened /dashboard')).toBe('Opened /dashboard') })
  it('a broken notebook is an empty one', () => expect(readBook({ rope: 'wild', trust: 'x', lessons: [{ id: '1', name: 'A', steps: [] }, 4] })).toEqual({ rope: 'usual', trust: [], lessons: [] }))
})

/** One row of aria_autopilot_actions, enough of it. */
function db(row: Record<string, unknown>) {
  const from = () => { let up: Record<string, unknown> | null = null, hit = true; const q: Record<string, unknown> = {}; const get = () => { if (up && hit) Object.assign(row, up); return { data: hit ? row : null, error: null } }; Object.assign(q, { select: () => q, limit: () => q, update: (v: Record<string, unknown>) => { up = v; return q }, eq: (k: string, v: unknown) => { if (k in row && row[k] !== v) hit = false; return q }, is: (k: string, v: unknown) => { if ((row[k] ?? null) !== v) hit = false; return q }, maybeSingle: async () => get(), then: (r: (x: unknown) => unknown) => r(get()) }); return q }
  return { from } as never
}
describe('a call she makes', () => {
  const r = { script: 'Is our milk coming today?', purpose: 'milk', lines: [] }
  it('says what she is first, and agrees to nothing', () => { expect(intro('Sip')).toMatch(/automated assistant calling for Sip/); expect(fit('Great, we agree to that price.', r, '')).toBe(ASK_OWNER); expect(fit('That will be $90.', r, 'hello')).not.toContain('90'); expect(fit('So $90, I’ll pass it on.', r, 'it is $90')).toContain('90') })
  it('only an approved call that was asked for this way', async () => { const a = { id: 'x', business_id: 'b', kind: 'voice_outbound_call', status: 'executed', executed_at: 't', action_data: { script: 's', talk: true } }; expect(await talkRow('x', db({ ...a }))).toMatchObject({ script: 's' }); expect(await talkRow('x', db({ ...a, action_data: { script: 's' } }))).toBeNull(); expect(await talkRow('x', db({ ...a, executed_at: null }))).toBeNull() })
  it('an allergen question never reaches the model, and what they said is kept', async () => { model.mockClear(); const row = { id: 'x', business_id: 'b', action_data: {} } as Record<string, unknown>; const o = await talkTurn({ id: 'x', business_id: 'b', data: {}, ...r }, 'does it contain nuts, I am allergic', db(row)); expect(o.reply).toBe(ASK_OWNER); expect(model).not.toHaveBeenCalled(); expect(String(row.outcome_note)).toContain('nuts') })
})
describe('copied into an email', () => {
  it('finds the other person, and not Aria or him', () => { expect(others({ from: 'Me <me@shop.com>', to: ['Sam <sam@bidfood.com>', 'aria@in.ariaos.site'], cc: ['me@shop.com'] }, ['ariaos.site'])).toEqual(['sam@bidfood.com']); expect(addressOf('a@b')).toBe('') })
  const ask = { businessId: 'b', ownerEmail: 'me@shop.com', people: ['sam@bidfood.com'], subject: 'Milk', asked: 'tell him Tuesday works', thread: 'Can we deliver Tuesday?' }
  it('waits for his yes with every word on it, and invents no figure', async () => { model.mockResolvedValueOnce({ raw: '{"body":"Hi Sam, Tuesday works. That is $45.","need":null}' }); made.mockClear(); await handOverEmail(ask); const d = (made.mock.calls as unknown as [{ subtitle: string; payload: { body: string } }][])[0][0]; expect(d.subtitle).toContain('Tuesday works'); expect(d.subtitle).not.toContain('45'); expect(d.payload.body).toBe(d.subtitle) })
  it('two people, or allergens, and nothing is written', async () => { made.mockClear(); model.mockClear(); await handOverEmail({ ...ask, people: ['a@b.co', 'c@d.co'] }); await handOverEmail({ ...ask, asked: 'is the cake gluten free for a coeliac?' }); expect(made).not.toHaveBeenCalled(); expect(model).not.toHaveBeenCalled() })
  it('goes out once, only when approved, and a failure is not called sent', async () => {
    const row = { id: 'x', business_id: 'b', kind: 'email_thread_reply', status: 'approved', executed_at: null, action_data: { to: 'sam@bidfood.com', body: '<b>Hi</b>', reply_to: 'me@shop.com' } } as Record<string, unknown>, send = vi.fn(async () => true)
    expect((await sendApprovedReply('b', 'x', db(row), send as never))?.sent).toBe(true); expect((send.mock.calls as unknown as [{ html: string; reply_to: string }][])[0][0]).toMatchObject({ reply_to: 'me@shop.com', html: expect.stringContaining('&lt;b&gt;') }); expect(row.status).toBe('executed')
    await sendApprovedReply('b', 'x', db(row), send as never); expect(send).toHaveBeenCalledOnce()
    const p = { ...row, status: 'pending', executed_at: null }; expect(await sendApprovedReply('b', 'x', db(p), send as never)).toBeNull()
    const f = { ...row, status: 'approved', executed_at: null } as Record<string, unknown>; expect((await sendApprovedReply('b', 'x', db(f), (async () => false) as never))?.sent).toBe(false); expect(f.status).toBe('approved'); expect(f.executed_at).toBeNull()
  })
})
