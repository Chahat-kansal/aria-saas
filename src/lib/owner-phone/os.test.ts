import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { springStep, project, Speed, curve } from './motion'
import { appFor, atCard, atIcon, maxLive, readWins, shown, trim, type Win } from './windows'
import { cardHeight, CARDS, FIRST, DESIGNS, START, wearing, pack, inOrder, moveKey, suggest, countOpen, partOfDay, readSaved, FRESH, laterUntil } from './layout'
import { searchTerm } from './search-term'
import { ahead, asked, comingUp, dueWord, hours, isNews, liveLine, oneTap, openWords, piles, quickApprove, readable, sortWaiting, under, versus, week, type Facts } from './live'
import type { TileData } from '@/lib/owner-app/phone-data'
import type { OwnerDecision } from '@/lib/owner-app/decisions'

const d = (o: Partial<OwnerDecision>) => ({ id: 'x', domain: 'supply', requires_stepup: false, amount_cents: null, kind: null, title: 'Order milk', ...o }) as OwnerDecision

describe('ARIA-PHONE-2 — movement', () => {
  it('a spring arrives, whatever speed it was let go at', () => {
    for (const v0 of [-20, 0, 8]) { let x = 0, v = v0; for (let i = 0; i < 180; i++) ({ x, v } = springStep(x, v, 1, 1 / 60, 0.4, 0.9)); expect(Math.abs(x - 1)).toBeLessThan(0.001) }
  })
  it('a flick counts more than where the thumb stopped, and a pause is a stop', () => {
    expect(project(0.2, 3)).toBeGreaterThan(0.5)
    const s = new Speed(); s.add(0, 0); s.add(50, 50); expect(s.at(50)).toBe(1000); expect(s.at(400)).toBe(0)
  })
  it('a phone too busy to report the thumb often still knows a flick', () => { const s = new Speed(); s.add(0, 0); s.add(150, 150); s.add(300, 300); expect(s.at(301)).toBe(1000) })
})

describe('ARIA-PHONE-3 — open apps', () => {
  const win = (id: number, used: number, o: Partial<Win> = {}): Win => ({ id, used, href: '/dashboard/a' + id, label: 'A' + id, tone: 'Stock', color: '#d9690f', live: true, ...o })
  it('keeps the newest alive and never the one on screen asleep, without changing the order frames are drawn in', () => {
    const l = [win(1, 1), win(2, 5), win(3, 3), win(4, 4), win(9, 0, { spare: true })], t = trim(l, 3, 1)
    expect(t.map(w => w.id)).toEqual([1, 2, 3, 4, 9]); expect(t.filter(w => w.live).map(w => w.id)).toEqual([1, 2, 4, 9])
  })
  it('the page kept warm is never a card, and never taken for an open app', () => { const l = [win(1, 1, { spare: true })]; expect(shown(l)).toEqual([]); expect(appFor(l, '/dashboard/a1')).toBeUndefined() })
  it('another person or a broken save gets no cards, and a card never leads outside Aria', () => {
    const raw = JSON.stringify({ who: 'a:owner', wins: [win(1, 1), { ...win(2, 2), href: 'https://evil.example' }, { ...win(3, 3), color: 'url(x)' }] })
    expect(readWins(raw, 'a:owner').map(w => [w.label, w.live])).toEqual([['A1', false]]); expect(readWins(raw, 'a:member')).toEqual([]); expect(readWins('{', 'a:owner')).toEqual([])
  })
  it('a small phone keeps fewer', () => { expect([maxLive(2), maxLive(8), maxLive(undefined)]).toEqual([2, 3, 3]) })
  it('an app grows from the middle of its icon, and the front card is in the middle', () => {
    const p = atIcon({ l: 100, t: 200, w: 60, h: 60 }, 390, 844); expect(p.x + 195 * p.s).toBeCloseTo(130); expect(p.y + 422 * p.s).toBeCloseTo(230)
    const c = atCard(0, 0, 390, 844); expect(c.x + 195 * c.s).toBeCloseTo(195)
  })
  it('a movement handed to the browser starts at the start and ends at the end', () => { const c = curve({ v: 3 }); expect([c[0], c[c.length - 1]]).toEqual([0, 1]); expect(c.length).toBeLessThan(95) })
})

describe('where things sit', () => {
  const app = (n: number) => Array.from({ length: n }, (_, i) => ({ key: 'a' + i, w: 1, h: 1 })), card = (key: string, w = 2) => ({ key, w, h: 2 })
  it('never drops or overlaps anything, on any size of phone', () => {
    const all = [card('c1'), ...app(7), card('c2', 4), ...app(40).map(a => ({ ...a, key: 'b' + a.key })), card('c3')]
    for (const rows of [3, 4, 6, 8]) {
      const pages = pack(all, rows); expect(pages.flat().map(c => c.key).sort()).toEqual(all.map(c => c.key).sort())
      for (const p of pages) { const seen = new Set<string>(); for (const c of p) for (let y = c.row; y < c.row + c.h; y++) for (let x = c.col; x < c.col + c.w; x++) { expect(x < 4 && y < rows && !seen.has(x + ':' + y)).toBe(true); seen.add(x + ':' + y) } }
    }
  })
  it('keeps a saved order, adds what is new at the end and forgets what is gone', () => {
    expect(inOrder(['a', 'b', 'c'], ['c', 'gone', 'a', 'c'])).toEqual(['c', 'a', 'b'])
    expect(moveKey(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd']); expect(moveKey(['a', 'b'], 'x', 'a')).toEqual(['a', 'b'])
  })
  it('a broken save shows the normal phone, and one bad field does not lose the rest', () => {
    for (const bad of [null, '', '[]', '{', '5']) expect(readSaved(bad)).toEqual(FRESH)
    const r = readSaved(JSON.stringify({ look: 'evil', theme: 'dark', cards: ['w:sales', 'w:nope'], tile: { stock: [9, 9], team: [2, 1] }, later: { a: 'x', b: 5 }, habits: { a: [1], b: [1, 0, 0, 0] } }))
    expect(r).toMatchObject({ look: 'grid', theme: 'dark', cards: ['w:date', 'w:sales'], tile: { team: [2, 1] }, later: { b: 5 }, habits: { b: [1, 0, 0, 0] } })
  })
})

describe('two designs, and the one before them', () => {
  it('each keeps its own arrangement when another is worn', () => {
    const mine = { ...FRESH, order: ['stock', 'team'], cards: ['w:ask'], later: { a: 5 } }, green = wearing(mine, 'aqua')
    expect(green).toMatchObject({ design: 'aqua', order: [], cards: START.aqua.cards, later: { a: 5 } })
    expect(wearing(readSaved(JSON.stringify(green)), 'pearl')).toMatchObject({ design: 'pearl', order: ['stock', 'team'], cards: ['w:ask'], later: { a: 5 } })
  })
  it('a phone saved before there were designs opens in lilac', () => { expect(readSaved('{"look":"list"}')).toMatchObject({ design: 'pearl', look: 'list', cards: START.pearl.cards }) })
  it('every card fits the shortest phone in every design', () => { for (const d of DESIGNS) for (const c of CARDS) for (const w of [true, false]) expect(cardHeight(c, d, w)).toBeLessThanOrEqual(6) })
})

describe('the apps you usually open now', () => {
  it('needs a habit, at that time of day, and lets an old one fade', () => {
    let h = {}; h = countOpen(h, 'stock', 0); expect(suggest(h, 0)).toEqual([])
    h = countOpen(h, 'stock', 0); expect(suggest(h, 0)).toEqual(['stock']); expect(suggest(h, 2)).toEqual([])
    for (let i = 0; i < 60; i++) h = countOpen(h, 'team', 0); expect(suggest(h, 0)).toEqual(['team'])
  })
  it('splits the day where a shop does', () => { expect([5, 11, 15, 21, 2].map(partOfDay)).toEqual([0, 1, 2, 3, 3]) })
  it('later is three hours, and never in the night', () => {
    expect(new Date(laterUntil(new Date(2027, 0, 1, 9))).getHours()).toBe(12)
    const n = new Date(laterUntil(new Date(2027, 0, 1, 20))); expect([n.getDate(), n.getHours()]).toEqual([2, 7])
    const e = new Date(laterUntil(new Date(2027, 0, 1, 2))); expect([e.getDate(), e.getHours()]).toEqual([1, 7])
  })
})

describe('what an app says without being opened', () => {
  const none: Facts = { sales: null, tile: null, acts: null, onShift: null, waiting: [], working: null }
  it('says nothing when nothing was read', () => { for (const id of ['team', 'stock', 'money', 'till', 'aria', 'bookings']) expect(liveLine(id, none, '2027-01-01')).toBeNull(); expect(versus(null)).toBeNull(); expect(comingUp(null, '2027-01-01')).toEqual([]) })
  it('someone late comes before everything else for the team', () => {
    const acts = { late_staff: [{ staff_member_id: '1', name: 'Alex Ng', shift_start: '', shift_start_local: '7:00 am', minutes_late: 12, sms_href: null, message: '' }], deliveries: [{ purchase_order_id: 'p', order_number: null, supplier: 'Milk Co', expected_date: '2027-01-02', total: null }], meetings: [], rostered_today: 1 }
    expect(liveLine('team', { ...none, acts, waiting: [d({ domain: 'people' })] }, '2027-01-01')).toBe('Alex is 12 min late')
    expect(liveLine('stock', { ...none, acts }, '2027-01-01')).toBe('Milk Co due tomorrow')
    expect(liveLine('stock', { ...none, acts, waiting: [d({})] }, '2027-01-01')).toBe('Order milk')
    expect(comingUp(acts, '2027-01-01').map(n => n.kind)).toEqual(['late', 'delivery'])
  })
  it('shows no stars, and names a decision that came without a name', () => {
    expect(readable(d({ title: '**Lock** prices', subtitle: '**The $56 in revenue** is low' }))).toMatchObject({ title: 'Lock prices', subtitle: 'The $56 in revenue is low' })
    expect(readable(d({ title: null, subtitle: null, aria_reason: '## Three staff have no start date' })).title).toBe('Three staff have no start date')
    expect(readable(d({ title: null, subtitle: null, aria_reason: null })).title).toBeNull()
  })
  it('names the day', () => { expect(dueWord('2027-01-01', '2027-01-01')).toBe('today'); expect(dueWord('2027-01-05', '2027-01-01')).toBe('on Tuesday') })
})

describe('ARIA-PHONE-4 — sales first', () => {
  it('a home screen from before gets the new cards at the front and loses nothing he arranged', () => {
    const r = readSaved(JSON.stringify({ design: 'pearl', order: ['stock', 'w:weather', 'team', 'w:shift'], cards: ['w:weather', 'w:waiting', 'w:ask', 'w:sales', 'w:shift'], wide: ['w:ask'], kept: { canopy: { order: ['a'], cards: ['w:sales'], wide: [] } } }))
    expect(r.cards).toEqual([...FIRST, 'w:shift']); expect(r.order.slice(0, 4)).toEqual(FIRST); expect(r.order.filter(k => !k.startsWith('w:'))).toEqual(['stock', 'team']); expect(r.kept.canopy).toEqual({ order: ['a'], cards: ['w:sales'], wide: [] })
    // and only once: what he changes afterwards is his
    const again = readSaved(JSON.stringify({ ...r, cards: ['w:weather'], order: ['team'] })); expect(again.cards).toEqual(['w:weather']); expect(again.order).toEqual(['team'])
  })
  it('depth is on until he turns it off, and stays off', () => { expect(readSaved('{}').depth).toBe(true); expect(readSaved(JSON.stringify({ depth: false })).depth).toBe(false) })
  it('a card he had taken away stays away', () => { expect(readSaved(JSON.stringify({ cards: ['w:ask'] })).cards).toEqual(['w:date', 'w:ask']) })
  it('on the shortest phone one row of icons still fits under the cards', () => { for (const k of ['pearl', 'aqua'] as const) expect(FIRST.reduce((t, c) => t + cardHeight(c, k, true, 5), 0)).toBeLessThanOrEqual(8) })

  const at = (id: string, n: number, o: Partial<OwnerDecision>) => d({ id, created_at: '2027-01-0' + n + 'T00:00:00Z', subtitle: null, ...o })
  it('a repeat is one question with a true count, and the newest is the one that opens', () => {
    const l = [1, 2, 3, 4].map(n => at('b' + n, n, { kind: 'bas_reminder', domain: 'compliance', title: 'BAS due in ' + (9 - n) + ' days', subtitle: 'BAS due in ' + (9 - n) + ' days (2027-02-28). Status: draft.' })), p = piles(l)
    expect(p).toHaveLength(1); expect(p[0].d.id).toBe('b4'); expect(asked(p[0])).toBe('28 Feb 2027. Status: draft. Asked 4 times.')
    // the next quarter is another question
    expect(piles([...l, at('n', 5, { kind: 'bas_reminder', domain: 'compliance', title: 'BAS due in 5 days', subtitle: 'BAS due in 5 days (2027-05-28).' })])).toHaveLength(2)
  })
  it('two bills are never one bill, and every sign-in is its own', () => {
    const bill = { kind: 'supplier_bills', domain: 'money' as const, title: 'Pay 3 supplier bills', amount_cents: 500, requires_stepup: true }
    expect(piles([at('a', 1, bill), at('b', 2, { ...bill, amount_cents: 600 })])).toHaveLength(2); expect(piles([at('a', 1, bill), at('b', 2, { ...bill, subtitle: 'Due Friday' })])).toHaveLength(2); expect(piles([at('a', 1, bill), at('b', 2, bill)])).toHaveLength(1)
    expect(piles([1, 2].map(n => at('s' + n, n, { kind: 'security_new_sign_in', title: 'Was this you?' })))).toHaveLength(2); expect(piles([at('x', 1, { title: null }), at('y', 2, { title: null })])).toHaveLength(2)
  })
  it('only something nobody has to answer is news: never money, a PIN, a sign-in or the law', () => {
    expect(isNews(d({ kind: 'brain_observation', domain: 'growth' }))).toBe(true)
    for (const o of [{ kind: 'leave_request' }, { kind: null }, { kind: 'bas_reminder' }, { kind: 'brain_observation', domain: 'money' as const }, { kind: 'brain_observation', amount_cents: 5 }, { kind: 'brain_observation', requires_stepup: true }, { kind: 'brain_observation', domain: 'compliance' as const }]) expect(isNews(d(o)), JSON.stringify(o)).toBe(false)
  })
  it('nothing is ever lost: what is hidden or put off is still counted somewhere', () => {
    const l = [at('1', 1, {}), at('2', 2, { kind: 'brain_observation', domain: 'growth', title: 'Seen' }), at('3', 3, { title: 'Other' }), at('4', 4, { kind: 'brain_observation', domain: 'growth', title: 'Seen too' })]
    const s = sortWaiting(l, { '3': 10 }, ['4', 'gone'], 5), ids = [...s.ask, ...s.news, ...s.later].flatMap(p => p.all.map(x => x.id)).concat(s.hidden.map(x => x.id)).sort()
    expect(ids).toEqual(['1', '2', '3', '4']); expect(s.hidden.map(x => x.id)).toEqual(['4']); expect(sortWaiting(l, { '3': 10 }, [], 11).later).toEqual([])
  })
  it('does not say the name twice, and leaves a date it cannot read alone', () => { expect(under(d({ title: 'Seen', subtitle: 'Seen: 3 left' }))).toBe('3 left'); expect(under(d({ title: 'x y', subtitle: 'Due 2027-13-45' }))).toBe('Due 2027-13-45') })

  const t = (o: Partial<TileData>) => ({ takings: 100, typical_by_now: 60, weekday: 'Saturday', ...o }) as TileData
  it('says how today compares in dollars, and nothing when there is nothing to compare with', () => {
    expect(ahead(t({}))).toBe('$40 ahead of a usual Saturday'); expect(ahead(t({ takings: 20 }))).toBe('$40 behind a usual Saturday'); expect(ahead(t({ typical_by_now: null }))).toBeNull()
  })
  it('the week adds up, and only names a best day when there is one', () => {
    const w = week([0, 10, 90, 20, 5, 5, 30], '2027-01-02'); expect(w.total).toBe(160); expect(w.line).toBe('Last 7 days, best on Tuesday'); expect(w.bars.map(b => b.label).join('')).toBe('SMTWTFS')
    expect(week([0, 0, 0, 0, 0, 0, 0], '2027-01-02').line).toBe('No sales in the last 7 days'); expect(week([5, 5, 0, 0, 0, 0, 0], '2027-01-02').line).toBe('Last 7 days')
  })
  it('draws the day from opening until now, and from an earlier sale if there was one', () => {
    expect(hours({ 9: 20 }, 7, 10).map(b => b.value)).toEqual([0, 0, 20, 0]); expect(hours({ 5: 20 }, 7, 8).map(b => b.label).join()).toBe('5,6,7,8'); expect(hours({}, null, 10)).toEqual([]); expect(hours({}, 9, 7)).toEqual([])
  })
  it('opening hours are the saved ones, and nothing when none are saved', () => {
    const r = [{ day_of_week: 6, open_time: '07:00:00', close_time: '15:30:00', is_closed: false }, { day_of_week: 0, open_time: null, close_time: null, is_closed: true }, { day_of_week: 5, open_time: '17:00', close_time: '02:00', is_closed: false }]
    expect(openWords(r, 6, 600)).toBe('Open since 7:00'); expect(openWords(r, 6, 300)).toBe('Opens at 7:00'); expect(openWords(r, 6, 1000)).toBe('Closed at 3:30'); expect(openWords(r, 6, 60)).toBe('Open since 5:00'); expect(openWords(r, 0, 600)).toBe('Closed today'); expect(openWords(r, 2, 600)).toBeNull()
  })
})

describe('safety', () => {
  it('money, anything with a PIN and a sign-in warning can never be approved from the list', () => {
    expect(quickApprove(d({}))).toBe(true)
    for (const o of [{ amount_cents: 0 }, { amount_cents: 500 }, { requires_stepup: true }, { domain: 'money' as const }, { kind: 'security_new_sign_in' }, { kind: 'security_data_export' }]) { expect(quickApprove(d(o)), JSON.stringify(o)).toBe(false); expect(oneTap(d(o))).toBe(false) }
    for (const kind of ['connector_write', 'hypothesis', 'bas_reminder', 'price_change']) expect(oneTap(d({ kind, domain: 'growth', title: 'Do it' })), kind).toBe(false)
    expect(oneTap(d({ kind: 'leave_request', domain: 'people', title: 'Leave request from Jordan' }))).toBe(true); expect(oneTap(d({ kind: 'flash_intervention', domain: null, title: 'Sms blast' }))).toBe(false); expect(quickApprove(d({ kind: 'connector_write' }))).toBe(true)
  })
  it('a search cannot carry a wildcard or a second filter', () => {
    expect(searchTerm('oat%')).toBe('oat'); expect(searchTerm('a,last_name.eq.x)')).toBe('a last name eq x'); expect(searchTerm('x')).toBeNull(); expect(searchTerm("O'Brien")).toBe("O'Brien"); expect(searchTerm('__')).toBeNull()
  })
  it('a yes on the home screen says what was shown, and opens the card when that is no longer so', () => {
    const t = readFileSync('src/components/owner-phone/use-phone-data.ts', 'utf8'); expect(t).toContain('shown: d.print'); expect(t).toMatch(/409 && \(j\.changed \|\| j\.already\)\) \{ void load\(\); return 'ask'/)
  })
})
