import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-2 B5 — the team chat against a small database that refuses what the live one refuses.
 * MUTATION CHECKS (each red, see RUN-TEAM-2.md): skip the conversation check in visible(); show a removed body; mark a must-read read on
 * open; drop the allergen check before the call; drop the saved translation; keep the person or the time with a mood answer; show counts before voting.
 */
const h = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>>, answer: 'नमस्ते', decisions: 0 }))
vi.mock('@/lib/supabase-admin', async () => { const m = await import('./test-db'); return { supabaseAdmin: { from: m.from, storage: m.storage } } })
vi.mock('@/lib/supabase-server', async () => { const m = await import('./test-db'); return { createServerSupabaseClient: () => ({ from: m.from }) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async (r: Record<string, unknown>) => { h.calls.push(r); return { ok: true, raw: h.answer } } }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => undefined }))
vi.mock('@/lib/decisions/createDecision', async () => { const m = await import('./test-db'); return { createDecision: async (p: Record<string, unknown>) => { const id = 'poll' + ++h.decisions; (m.db.t.aria_autopilot_actions ??= []).push({ id, business_id: p.business_id, kind: p.kind, title: p.title, status: 'pending', expires_at: p.expires_at, action_data: p.payload, domain: p.domain, created_at: '2026-12-23T03:00:00Z' }); return id } } })
import * as chat from './chat'
import { getInbox, getMessagesForBusiness, markRead } from './messages'
import { loadFacts } from './notices-store'
import { ownerDrafts, staffDrafts } from './notices'
import { B, db, seed } from './test-db'

const NOW = new Date('2026-12-23T03:00:00Z')
const sam = { business_id: B, me: 's1', owner: false }, alex = { business_id: B, me: 's2', owner: false }, kim = { business_id: B, me: 's3', owner: false }, owner = { business_id: B, me: 'own', owner: true }
const open = async (a: chat.Actor, k: string) => { const r = await chat.openThread(a, k); if (!r.ok) throw new Error(r.error); return r.messages }
const id = (r: chat.Did<{ id: string }>) => { if (!r.ok) throw new Error(r.error); return r.id }
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: NOW }) })
afterAll(() => { vi.useRealTimers() })
beforeEach(() => { seed(); db.down = ''; h.calls = []; h.answer = 'नमस्ते' })

describe('who sees what', () => {
  it('everyone sees the team chat; one-to-one is two people; a group is its members', async () => {
    await chat.say(sam, 'team', 'Hi all'); await chat.say(sam, 'dm:s2', 'Just us'); const g = id(await chat.makeGroup(sam, 'Weekend', ['s2'])); await chat.say(alex, 'group:' + g, 'Group hi')
    const home = await chat.chatHome(alex, NOW)
    expect(home.threads.map(t => [t.name, t.last, t.unread])).toEqual([['Everyone', 'Hi all', 1], ['Weekend', 'Group hi', 0], ['Sam L.', 'Just us', 1]])
    expect((await chat.chatHome(kim, NOW)).threads.map(t => t.name)).toEqual(['Everyone'])
    expect(await chat.openThread(kim, 'group:' + g)).toMatchObject({ ok: false, status: 404 })
    expect(await open(kim, 'dm:s1')).toEqual([])
    // The owner's older message screen does not show what two staff wrote to each other.
    expect((await getMessagesForBusiness(B) as Array<{ body: string }>).map(m => m.body)).toEqual(['Hi all'])
    expect(JSON.stringify(home.people)).not.toMatch(/mobile|email|u1/)
  })
  it('the owner’s message list says it failed rather than quietly showing a short one', async () => {
    await chat.say(sam, 'team', 'Hi all')
    for (const table of ['businesses', 'staff_members']) { db.down = table; await expect(getMessagesForBusiness(B)).rejects.toThrow('connection lost') }
  })
  it('opening marks it read for that person only, and a repeat of the same send is one message', async () => {
    const mid = '11111111-1111-4111-8111-111111111111'
    await chat.say(sam, 'team', 'Hi', { id: mid }); expect(await chat.say(sam, 'team', 'Hi', { id: mid })).toEqual({ ok: true, id: mid })
    expect(db.t.staff_messages).toHaveLength(1)
    await open(alex, 'team')
    expect((await chat.chatHome(alex, NOW)).threads[0].unread).toBe(0)
    expect((await chat.chatHome(kim, NOW)).threads[0].unread).toBe(1)
  })
  it('nobody can remove, confirm or translate a message from a conversation they are not in', async () => {
    const m = id(await chat.say(sam, 'dm:s2', 'Secret'))
    for (const r of [await chat.removeMessage(kim, m), await chat.removeMessage(owner, m), await chat.translateMessage(kim, m, 'hi'), await chat.confirmRead(kim, m)]) expect(r).toMatchObject({ ok: false, status: 404 })
    expect(h.calls).toEqual([])
  })
})
describe('removing', () => {
  it('hides it everywhere, its notice included, and keeps the record', async () => {
    const m = id(await chat.say(sam, 'team', 'Oops'))
    db.t.staff_messages.push({ id: 'n', business_id: B, sender_id: 's1', recipient_id: 's2', subject: `message|${m}`, body: 'Sam: Oops', is_broadcast: false, thread_id: '0a71ce00-0000-4000-8000-000000000001', created_at: NOW.toISOString() })
    expect(await chat.removeMessage(alex, m)).toMatchObject({ ok: false, status: 403 })
    expect(await chat.removeMessage(owner, m)).toEqual({ ok: true })
    expect((await open(alex, 'team'))[0]).toMatchObject({ removed: true, body: '' })
    expect(await getInbox(B, 's2')).toEqual([])
    expect(db.t.staff_messages.find(r => r.id === m)).toMatchObject({ body: 'Oops', held_reason: 'removed' })
    expect(db.t.staff_messages.find(r => r.id === 'n')!.body).toBe('This message was removed.')
  })
})
describe('must-read', () => {
  it('only the owner posts one; opening is not confirming; the owner sees who is left', async () => {
    expect(await chat.say(sam, 'team', 'x', { must: 'y' })).toMatchObject({ ok: false, status: 403 })
    const m = id(await chat.say(owner, 'team', 'Lock the back door', { must: 'New closing steps' }))
    expect((await open(alex, 'team'))[0]).toMatchObject({ kind: 'must', title: 'New closing steps', confirmed: false, seen: null })
    await markRead(B, 's2', m)
    expect((await open(alex, 'team'))[0].confirmed).toBe(false)
    expect((await chat.chatHome(alex, NOW)).threads[0].must).toBe(1)
    await chat.confirmRead(alex, m)
    expect((await open(alex, 'team'))[0].confirmed).toBe(true)
    expect((await open(owner, 'team'))[0].seen).toEqual({ done: ['Alex W.'], waiting: ['Kim N.', 'Sam L.'] })
  })
})
describe('translate', () => {
  it('no call until tapped; saved for the next person; the same words again cost nothing', async () => {
    const m = id(await chat.say(sam, 'team', 'Running late'))
    await open(alex, 'team'); expect(h.calls).toHaveLength(0)
    expect(await chat.translateMessage(alex, m, 'hi')).toEqual({ ok: true, translation: 'नमस्ते', language: 'Hindi', cached: false })
    db.t.translation_cache = [] // the one saved to the message is enough on its own
    expect(await chat.translateMessage(kim, m, 'hi')).toMatchObject({ cached: true })
    expect(h.calls).toHaveLength(1)
    db.t.translation_cache = []; h.calls = []
    const once = id(await chat.say(sam, 'team', 'On my way')); await chat.translateMessage(kim, once, 'hi')
    const again = id(await chat.say(sam, 'team', 'On my way'))
    expect(await chat.translateMessage(kim, again, 'hi')).toMatchObject({ cached: true })
    expect(h.calls).toHaveLength(1)
    expect(h.calls[0]).toMatchObject({ businessId: B, model: 'haiku', agentKey: 'staff_translate' })
  })
  it('an allergen message is refused before any call, and one the words miss is refused after it and never saved', async () => {
    expect(await chat.translateMessage(alex, id(await chat.say(sam, 'team', 'Table 4 has a peanut allergy')), 'hi')).toMatchObject({ ok: false, status: 422 })
    expect(h.calls).toHaveLength(0)
    h.answer = 'ALLERGEN'
    expect(await chat.translateMessage(alex, id(await chat.say(sam, 'team', 'मेज़ 4 को मूंगफली से एलर्जी')), 'en-AU')).toMatchObject({ ok: false, status: 422 })
    h.answer = 'Table 4 is allergic to peanuts'
    expect(await chat.translateMessage(alex, id(await chat.say(sam, 'team', 'मूंगफली')), 'en-AU')).toMatchObject({ ok: false, status: 422 })
    expect(db.t.message_translations ?? []).toEqual([]); expect(db.t.translation_cache ?? []).toEqual([])
  })
})
describe('thanks, mood and polls', () => {
  it('thanks to one person is seen by the two of them and the owner, who can take it down; nothing else they write is', async () => {
    expect(await chat.giveKudos(sam, 's2', 'closing for me', NOW, true)).toEqual({ ok: true }); await chat.say(sam, 'dm:s2', 'And a secret')
    expect((await open(alex, 'dm:s1')).map(m => [m.kind, m.body])).toEqual([['kudos', 'Thank you, Alex W.: closing for me'], ['text', 'And a secret']]); expect((await open(sam, 'dm:s2'))[0].kind).toBe('kudos')
    expect(await open(kim, 'team')).toEqual([]); expect(await open(kim, 'dm:s1')).toEqual([]); expect((await chat.chatHome(kim, NOW)).thanks).toBeUndefined()
    const seen = (await chat.chatHome(owner, NOW)).thanks!; expect(seen.map(t => [t.from, t.to, t.body])).toEqual([['Sam L.', 'Alex W.', 'Thank you, Alex W.: closing for me']])
    expect(await chat.removeMessage(kim, seen[0].id)).toMatchObject({ ok: false, status: 404 }); expect(await chat.removeMessage(alex, seen[0].id)).toMatchObject({ ok: false, status: 403 })
    expect(await chat.removeMessage(owner, seen[0].id)).toEqual({ ok: true }); expect((await chat.chatHome(owner, NOW)).thanks).toEqual([]); expect((await open(alex, 'dm:s1'))[0].removed).toBe(true)
  })
  it('one thank-you a day, said to everyone', async () => {
    expect(await chat.giveKudos(sam, 's2', 'the lunch rush', NOW)).toEqual({ ok: true })
    expect(await chat.giveKudos(sam, 's3', '', NOW)).toMatchObject({ ok: false, error: 'You have already thanked someone today. Tomorrow you can again.' })
    expect((await open(kim, 'team')).map(m => [m.kind, m.body])).toEqual([['kudos', 'Thank you, Alex W.: the lunch rush']])
  })
  it('a mood answer is kept with the week and nothing else, once each', async () => {
    expect(await chat.answerMood(sam, 1, NOW)).toEqual({ ok: true })
    expect(await chat.answerMood(sam, 4, NOW)).toMatchObject({ ok: false })
    const { id: _id, ...kept } = db.t.team_mood[0]
    expect(kept).toEqual({ business_id: B, week_start: '2026-12-21', score: 1, created_at: '2026-12-21T00:00:00Z' })
    expect((db.t.staff_members[0].custom_fields as Record<string, unknown>)).toEqual({ mood_week: '2026-12-21' })
    // The week still running is never shown, whatever the view holds.
    db.t.team_mood_weekly = [{ business_id: B, week_start: '2026-12-21', avg_score: 2, responses: 4 }, { business_id: B, week_start: '2026-12-14', avg_score: '3.25', responses: 4 }]
    expect((await chat.chatHome(owner, NOW)).mood.weeks).toEqual([{ week_start: '2026-12-14', avg_score: 3.25, responses: 4 }])
  })
  it('counts show once you have voted; the owner closes it and the result is said to everyone', async () => {
    expect(await chat.startPoll(sam, 'Lunch?', ['Mon', 'Tue'], 2, true)).toMatchObject({ ok: false, status: 403 })
    const now = new Date(); await chat.startPoll(owner, 'Lunch?', ['Mon', 'Tue'], 2, true, now)
    const pid = (await chat.chatHome(sam, now)).polls[0].id
    await chat.vote(sam, pid, 'o2')
    expect((await chat.chatHome(alex, now)).polls[0].options.map(o => o.votes)).toEqual([null, null])
    expect((await chat.chatHome(sam, now)).polls[0]).toMatchObject({ mine: 'o2', decision: true, voted: 1, options: [{ votes: 0 }, { votes: 1 }] })
    expect(await chat.vote(sam, pid, 'o1')).toMatchObject({ ok: false, error: 'You have already voted.' })
    expect(await chat.endPoll(alex, pid)).toMatchObject({ status: 403 })
    expect(await chat.endPoll(owner, pid)).toEqual({ ok: true })
    expect((await open(sam, 'team')).at(-1)!.body).toBe('Lunch? Decided: Tue (1 of 1).')
  })
})
it('a group message tells its members, a message to the owner tells the owner, and a photo opens by a private link', async () => {
  const g = id(await chat.makeGroup(sam, 'Weekend', ['s2'])); await chat.say(sam, 'group:' + g, 'On at 7?'); await chat.say(sam, 'dm:own', 'Can we talk?')
  const f = await loadFacts(B, NOW), said = (who: string) => staffDrafts(f, who, new Map()).filter(d => d.kind === 'message').map(d => d.body)
  expect(said('s2')).toEqual(['Sam: On at 7?']); expect(said('s3')).toEqual([])
  expect(ownerDrafts(f).map(d => d.body)).toEqual(['Sam Lee: Can we talk?'])
  const p = id(await chat.sayPhoto(sam, 'dm:s2', new Uint8Array([0xff, 0xd8, 1]), ''))
  expect((await open(alex, 'dm:s1'))[0].photo).toBe(`https://signed/chat-photos/b1/${p}.jpg`)
  expect(await chat.sayPhoto(sam, 'team', new Uint8Array([1, 2]), '')).toMatchObject({ ok: false, status: 400 })
})
