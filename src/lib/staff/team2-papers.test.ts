import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-2 — the handbook's record of who read which words, first days, recipe sign-off, and "Ask about me".
 * MUTATION CHECKS (each red, see RUN-TEAM-2.md): a read of old words counts; the earlier read is lost; the owner is asked to read; "I can make this" signs off;
 * someone else's signed copy opens; a colleague's pay answered with mine; an allergen question reaches the model; a topic the model made up
 * is used; a missing rate priced as a number; a switched-off login kept in the welcome.
 */
const h = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>>, raw: '{"topic":"none","day":null}', limited: false, me: 's1' as string | null, pay: 14000 as number | null }))
vi.mock('@/lib/supabase-admin', async () => { const m = await import('./test-db'); return { supabaseAdmin: { from: m.from, storage: m.storage } } })
vi.mock('@/lib/supabase-server', async () => { const m = await import('./test-db'); return { createServerSupabaseClient: () => ({ from: m.from }) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async (r: Record<string, unknown>) => { h.calls.push(r); return { ok: true, raw: h.raw } } }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: !h.limited }) }))
vi.mock('./portal', async o => ({ ...(await o<typeof import('./portal')>()), resolvePortalIdentity: async () => (h.me ? me(h.me) : null) }))
vi.mock('./cover', async o => ({ ...(await o<typeof import('./cover')>()), payFor: async (_b: string, _s: string, l: Array<{ id: string }>) => new Map(l.map(x => [x.id, h.pay])) }))
import { answer, dayOf, picked, refuse, span, topicOf, understand, type AskData } from './ask-me'
import { askMe } from './ask-me-store'
import { hasAllergenContent } from '@/lib/aria/language/staff-translate'
import type { PortalIdentity } from './portal'
import type { HomeData } from './portal-home'
import { editPage, hasGap, markRead, pagesFor, readEarlier, toRead, type Page } from './handbook'
import { changeHandbook, loadHandbook, print } from './handbook-store'
import { loadFacts } from './notices-store'
import { staffDrafts } from './notices'
import { videoLink } from './team-papers'
import { askSignOff, myPapers, ownerPapers, recipesFor, saveWelcome, setRecipes, setStart, signOff, tickFirstDay } from './team-papers-store'
import { B, db, seed } from './test-db'

const NOW = new Date('2026-12-23T03:00:00Z'), TODAY = '2026-12-23', R = '00000000-0000-4000-8000-0000000000c1'   // Wednesday
function me(id: string): PortalIdentity { return { staff_member_id: id, business_id: B, first_name: 'Sam', last_name: 'Lee', preferred_name: null, position: 'Barista', employment_type: 'casual', color: '#000', pay_type: 'hourly', portal_enabled: true, user_id: 'u1' } }
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: NOW }) })
afterAll(() => { vi.useRealTimers() })
beforeEach(() => {
  seed(); db.down = ''; Object.assign(h, { calls: [], raw: '{"topic":"none","day":null}', limited: false, me: 's1', pay: 14000 })
  Object.assign(db.t, { agent_settings: [], recipes: [{ id: R, business_id: B, name: 'Flat white', category: 'Coffee', serves: 1, prep_time_minutes: 2, notes: 'Stretch the milk', is_active: true, deleted_at: null, cost_cents: 90, allergens: ['dairy'] }], recipe_ingredients: [{ recipe_id: R, business_id: B, ingredient_name: 'Milk', quantity: 150, unit: 'ml', notes: null, cost_cents: 30, allergens: ['dairy'] }], staff_recipe_training: [] })
})

describe('the handbook is the one record of who read which words', () => {
  const write = (o: Partial<Page> = {}) => changeHandbook(B, h => ({ ...h, pages: [...h.pages, { id: 'p1', title: 'Phones', body: 'Phones stay in your locker.', v: 1, must_read: true, on: true, updated_at: NOW.toISOString(), ...o }] }))
  const edit = (body: string, again = true, on = true) => changeHandbook(B, h => ({ ...h, pages: h.pages.map(p => editPage(p, { title: p.title, body, must_read: p.must_read, on }, again, NOW.toISOString(), print)) }))
  const read = async (who: string, hash?: string, v = 1, at = 'T1') => changeHandbook(B, h => markRead(h, 'p1', who, { v, hash }, at)), page = async () => (await loadHandbook(B)).pages[0]
  it('new words ask everyone again; the old words and the old read are kept', async () => {
    await write(); const one = (await page()).hash!; expect(await read('s1', one)).toBeNull()
    expect(pagesFor(await loadHandbook(B), 's1')[0]).toMatchObject({ read_at: 'T1', changed: false }); expect(toRead(await loadHandbook(B), 's2')).toHaveLength(1)
    await edit('Phones stay in your bag.')
    expect(pagesFor(await loadHandbook(B), 's1')[0]).toMatchObject({ v: 2, read_at: null, changed: true })
    expect(await read('s1', one)).toMatch(/just changed/)   // their screen still had the old words
    expect(await read('s1', (await page()).hash, 2, 'T2')).toBeNull()
    const h2 = await loadHandbook(B); expect(h2.read.p1.s1).toMatchObject({ v: 2, at: 'T2', before: [{ v: 1, at: 'T1', hash: one }] }); expect(h2.pages[0].past).toMatchObject([{ v: 1, body: 'Phones stay in your locker.', hash: one }])
  })
  it('a small fix asks nobody again, but the record says they read the earlier words', async () => {
    await write(); await read('s1', (await page()).hash); const old = (await page()).hash!; await edit('Phones stay in your locker!', false)
    const h1 = await loadHandbook(B); expect(toRead(h1, 's1')).toEqual([]); expect(readEarlier(h1, h1.pages[0], 's1')).toBe(true); expect(h1.pages[0].past).toHaveLength(1)
    expect(await read('s2', old)).toMatch(/just changed/)
    await edit('Phones stay in your locker!'); expect((await page()).past).toHaveLength(1)   // the same words again are not a change
  })
  it('switched off it goes, but its record stays; reading twice keeps the first date; an old phone with no fingerprint still counts', async () => {
    await write(); await read('s1'); await read('s1', (await page()).hash, 1, 'T9'); expect((await loadHandbook(B)).read.p1.s1.at).toBe('T1')
    await edit('Phones stay in your locker.', false, false); const h1 = await loadHandbook(B); expect(pagesFor(h1, 's1')).toEqual([]); expect(h1.read.p1.s1.v).toBe(1); expect(await read('s2')).toMatch(/no longer in the handbook/)
  })
  it('one kind of notice, worded for a change, and never to the owner who wrote it', async () => {
    db.t.staff_members.find(x => x.id === 'own')!.user_id = 'owner1'; await write()
    const told = async (id: string) => staffDrafts(await loadFacts(B, NOW), id, new Map()).filter(d => /Phones/.test(d.body)).map(d => [d.kind, d.key, d.body])
    expect(await told('s1')).toEqual([['todo', 'todo|page|p1|1', 'Please read “Phones” in the handbook.']]); expect(await told('own')).toEqual([])
    await edit('Phones stay in your bag.'); expect(await told('s1')).toEqual([['todo', 'todo|page|p1|2', '“Phones” in the handbook has changed. Please read it again.']])
    expect((await myPapers(B, 's1', TODAY)).to_read).toEqual(['Phones'])
  })
  it('Ask about me reads the same list, and a gap in a template is caught', async () => {
    await write(); expect(await askMe(me('s1'), 'any policies to read?', NOW)).toEqual({ text: 'You still have one handbook page to read: Phones.', link: { href: '/staff/portal/handbook', label: 'Handbook' } })
    expect([hasGap('How we work at {{business}}.'), hasGap('How we work here.')]).toEqual([true, false])
  })
})

describe('first days', () => {
  it('shows from a week before for three weeks, with the buddy told, and only their own list can be ticked', async () => {
    expect(await saveWelcome(B, { words: 'Hi', video: 'javascript:alert(1)', tasks: [] })).toMatch(/link does not look right/)
    expect([videoLink('http://x.com/a'), videoLink('https://youtu.be/abc')]).toEqual([null, 'https://youtu.be/abc'])
    await saveWelcome(B, { words: 'Hi', video: 'https://youtu.be/abc', tasks: [{ id: 't1', title: 'Meet everyone' }] }); await setStart(B, 's1', { buddy_id: 's2', on: '2026-12-28' })
    expect((await myPapers(B, 's1', TODAY)).welcome).toEqual({ words: 'Hi', video: 'https://youtu.be/abc', buddy: 'Alex', tasks: [{ id: 't1', title: 'Meet everyone', done: false }] })
    expect((await myPapers(B, 's2', TODAY))).toMatchObject({ welcome: null, buddy_for: ['Sam'] })
    expect(await tickFirstDay(B, 's1', 't1', true, TODAY, NOW)).toBeNull(); expect(await tickFirstDay(B, 's2', 't1', true, TODAY, NOW)).toMatch(/no longer on your list/)
    expect((await ownerPapers(B, TODAY, 'owner1')).starts).toEqual([{ id: 's1', name: 'Sam Lee', on: '2026-12-28', buddy: 'Alex Wu', done: 1, of: 1 }])
    for (const day of ['2026-12-20', '2027-01-19']) expect((await myPapers(B, 's1', day)).welcome).toBeNull()
  })
  it('a person opens only their own signed copy', async () => {
    const pack = { id: 'pk', staff_member_id: 's1', created_at: 'T', expires_on: '2026-12-01', closed_at: null, finished_at: 'T', docs: [{ id: 'd1', name: 'Letter', signed: { at: NOW.toISOString(), name: 'Sam Lee', drawn: false, file: 'f', record_hash: 'x' } }], statements: {}, checklist: [] }
    db.t.agent_settings = [{ business_id: B, agent_type: 'team_onboarding', config: { packs: { pk: pack } }, updated_at: 'T' }]
    expect((await myPapers(B, 's1', TODAY)).signed).toEqual([{ pack: 'pk', doc: 'd1', name: 'Letter', at: NOW.toISOString() }]); expect((await myPapers(B, 's2', TODAY)).signed).toEqual([])
    const { GET } = await import('@/app/api/staff/portal/papers/signed/route'), open = async () => (await GET(new Request('http://x/?pack=pk&doc=d1'))).json() as Promise<{ error: string }>
    h.me = 's2'; expect((await open()).error).toBe('Not found'); h.me = 's1'; expect((await open()).error).toBe('The signed copy could not be opened.')
  })
})

describe('recipes', () => {
  it('nothing until the owner opens them; then how to make it, and never a cost or an allergen', async () => {
    expect(await askSignOff(B, 's1', R, NOW)).toMatch(/not switched on/)
    await setRecipes(B, true); const r = await recipesFor(B, 's1')
    expect(r[0]).toMatchObject({ name: 'Flat white', status: 'not_started', ingredients: [{ name: 'Milk', amount: '150 ml', notes: null }] }); expect(JSON.stringify(r)).not.toMatch(/dairy|cost|allergen/i)
  })
  it('"I can make this" only asks; the owner signs, and it cannot be asked away again', async () => {
    await setRecipes(B, true); expect(await askSignOff(B, 's1', R, NOW)).toBeNull()
    expect(db.t.staff_recipe_training[0]).toMatchObject({ status: 'needs_review' }); expect((await ownerPapers(B, TODAY, 'owner1')).to_watch).toMatchObject([{ name: 'Sam Lee', recipe: 'Flat white' }])
    await signOff(B, { staff_id: 's1', recipe_id: R, yes: false, words: 'Milk too hot', by: null }, NOW); expect((await recipesFor(B, 's1'))[0]).toMatchObject({ status: 'in_progress', said: 'Milk too hot' })
    await signOff(B, { staff_id: 's1', recipe_id: R, yes: true, words: '', by: 'own' }, NOW); expect(db.t.staff_recipe_training[0]).toMatchObject({ status: 'completed', signed_off_by: 'own', completed_at: NOW.toISOString() })
    expect(await askSignOff(B, 's1', R, NOW)).toMatch(/already signed off/); expect(await signOff(B, { staff_id: 'zz', recipe_id: R, yes: true, words: '', by: null })).toMatch(/not on your team/)
  })
})

describe('ask about me: the rules', () => {
  it('places everyday questions', () => {
    const t = (q: string) => topicOf(q)
    expect(['What am I paid on Sunday?', 'how much leave do i have', 'how much paid leave have I got', 'When do I work next?', 'am I on tomorrow', 'when is payday', 'When do I get paid?', 'who am I on with', 'how many hours this week', 'did my super get paid', "I'm sick, what do I do", 'does my RSA expire soon', 'where is my payslip', 'what will I make on Friday'].map(t))
      .toEqual(['pay', 'leave', 'leave', 'shifts', 'shifts', 'pay_day', 'pay_day', 'with', 'hours', 'super', 'cant_come', 'certificates', 'pay_slip', 'pay'])
    expect(['How do I make a latte?', 'why is the printer jammed', 'hello'].map(t)).toEqual([null, null, null])
  })
  it('finds the day', () => {
    expect(understand('What am I paid on Sunday?', TODAY)).toEqual({ topic: 'pay', day: 'sun' }); expect(span({ topic: 'pay', day: 'sun' }, TODAY)).toMatchObject({ from: '2026-12-27', words: 'Sunday 27 December' })
    expect(dayOf('am I on the 2nd of Jan', TODAY)).toEqual({ day: null, date: '2027-01-02' }); expect(dayOf('am I on 26 December', TODAY).date).toBe('2026-12-26')
    expect(span({ topic: 'hours', day: 'this_week' }, TODAY)).toEqual({ from: '2026-12-21', to: '2026-12-27', words: 'this week' }); expect(span({ topic: 'pay', day: 'wed' }, TODAY)?.words).toBe('today')
  })
  it('refuses allergens, the shop, and anyone else', () => {
    const r = (q: string) => refuse(q, ['Alex', 'Will'], hasAllergenContent)
    expect(['Is the cake gluten free?', 'What price is a flat white?', 'how much stock of milk', "What is Alex's pay?", 'how much is alex paid', 'how many hours did Will do', 'what does my manager earn'].map(r)).toEqual(['allergen', 'shop', 'shop', 'others', 'others', 'others', 'others'])
    expect(['Will I be on Sunday?', 'am I on with Alex tomorrow, who is with me', 'what am I paid Sunday'].map(r)).toEqual([null, null, null])
  })
  it('takes only a topic and day from the list, whatever else a model says', () => {
    expect(picked('Sure! {"topic":"pay","day":"sun","answer":"$900"}')).toEqual({ topic: 'pay', day: 'sun' }); expect(picked('{"topic":"pay","day":"someday"}')).toEqual({ topic: 'pay', day: null })
    expect([picked('{"topic":"stock","day":null}'), picked('{"topic":"none"}'), picked('You earn $900')]).toEqual([null, null, null])
  })
})

describe('ask about me: the answers', () => {
  const shift = (id: string, start: string, end: string, h = 5.5) => ({ shift_id: id, week_start: '', start_time: start, end_time: end, hours: h, role: 'Barista', area_name: null, confirmed_by_staff: true, notes: null, break_minutes: 30, declined_at: null, decline_reason: null, moved_from: null, tasks: [], can_answer: true })
  const home = { me: { employment_type: 'casual' }, today: TODAY, shifts: [shift('a', '2026-12-24T09:00:00', '2026-12-24T15:00:00'), shift('b', '2026-12-27T08:00:00', '2026-12-27T14:00:00')], with: { a: ['Alex'], b: [] }, weeks: [{ from: '2026-12-21', to: '2026-12-27', hours: 6, pay_cents: 21000, shifts: 1, waiting: 0 }, { from: '2026-12-14', to: '2026-12-20', hours: 12, pay_cents: null, shifts: 2, waiting: 1 }], balances: [], leave_waiting: 0, papers: [] } as unknown as HomeData
  const data = (o: Partial<AskData> = {}): AskData => ({ home, pay: new Map([['a', 17600], ['b', 24640]]), wallet: null, slip: null, policies: null, ...o }), say = (q: string, o?: Partial<AskData>) => answer(understand(q, TODAY)!, data(o)).text
  it('pay for a day is that shift’s own figure, said as before tax', () => {
    expect(say('What am I paid on Sunday?')).toBe('Sunday 27 December 08:00 to 14:00: about $246.40. That is before tax, at your rate with weekend, evening and holiday rates. Your pay slip is the final figure.')
    expect(say('What am I paid on Friday?')).toBe('You are not on the published roster Friday 25 December. So there is no pay to work out.')
    expect(say('what have I earned this week')).toContain('you have earned about $210.00 for 6h. The 2 shifts still to come this week would add about $422.40.')
  })
  it('unknown stays unknown', () => {
    const t = say('What am I paid on Sunday?', { pay: new Map([['b', null]]) }); expect(t).toContain('unknown'); expect(t).not.toContain('$')
    expect(say('what did I earn last week')).toContain('unknown'); expect(say('when is pay day')).toMatch(/has not put its pay day/); expect(say('how much leave do I have')).toMatch(/no paid leave balance/)
  })
  it('shifts, company, hours and calling in', () => {
    expect(say('When do I work next?')).toBe('Your next shift is tomorrow 09:00 to 15:00, Barista. After that: Sunday 27 December 08:00 to 14:00.')
    expect(say('who am I on with tomorrow')).toBe('Tomorrow 09:00 to 15:00 you are on with Alex.'); expect(say('who is on with me Sunday')).toContain('nobody else is rostered')
    expect(say('how many hours this week')).toBe('You have worked 6h so far this week, and 11h more is rostered.'); expect(say("I'm sick")).toContain('tap “I can’t”')
  })
})

describe('ask about me: who gets asked', () => {
  const pub = () => { db.t.pos_rosters = [{ business_id: B, week_start: '2026-12-21', published: true, status: 'published', shifts: [{ id: 'x', staff_member_id: 's1', staff_name: 'Sam', start_time: '2026-12-27T08:00:00', end_time: '2026-12-27T14:00:00', break_minutes: 30 }, { id: 'y', staff_member_id: 's2', staff_name: 'Alex', start_time: '2026-12-26T08:00:00', end_time: '2026-12-26T14:00:00', break_minutes: 30 }] }] }
  it('a question the rules know costs nothing and reads only my shifts', async () => {
    pub(); expect((await askMe(me('s1'), 'What am I paid on Sunday?', NOW)).text).toContain('about $140.00'); expect((await askMe(me('s1'), 'am I on Saturday', NOW)).text).toContain('not on the published roster'); expect(h.calls).toEqual([])
  })
  it('allergens, stock and other people never reach the model', async () => {
    for (const q of ['Is the brownie nut free?', 'Any oat milk in stock?', 'How much does Alex get paid?']) expect((await askMe(me('s1'), q, NOW)).link).toBeNull()
    expect(h.calls).toEqual([])
  })
  it('an odd question is sorted by the model and still answered from the record; a made-up topic is not', async () => {
    pub(); h.raw = '{"topic":"shifts","day":"sun","answer":"You are off"}'
    expect((await askMe(me('s1'), 'Gotta drag myself in this weekend, sunday I mean?', NOW)).text).toBe('You are on Sunday 27 December 08:00 to 14:00.')
    expect(h.calls[0]).toMatchObject({ businessId: B, model: 'haiku', requestSummary: 'staff_ask_me' })
    h.raw = '{"topic":"horoscope","day":null}'; expect((await askMe(me('s1'), 'tell me my horoscope', NOW)).text).toMatch(/^I can help with/)
    h.limited = true; h.calls = []; expect((await askMe(me('s1'), 'tell me my horoscope', NOW)).text).toMatch(/^I can help with/); expect(h.calls).toEqual([])
  })
  it('nothing about the question is stored', async () => { const was = JSON.stringify(db.t); await askMe(me('s1'), 'When do I work next?', NOW); expect(JSON.stringify(Object.fromEntries(Object.entries(db.t).filter(([, v]) => v.length)))).toBe(JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(was) as Record<string, unknown[]>).filter(([, v]) => v.length)))) })
})
