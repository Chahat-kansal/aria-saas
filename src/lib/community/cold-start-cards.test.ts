import { describe, it, expect, vi, beforeEach } from 'vitest'
// M195 — cards for a quiet feed: built only from what is true, and never how many sales a shop made.
const h = vi.hoisted(() => ({ say: (() => ({ cards: [] })) as (facts: string) => unknown, calls: 0 }))
vi.mock('@/lib/aria/providers/anthropic', () => ({ callAnthropic: async (p: { userPrompt: string }) => { h.calls++; return { data: h.say(p.userPrompt) } } }))
const { generateColdStartCards } = await import('./cold-start-cards')
let n = 0
const shop = (x: object = {}) => ({ business_id: 'b' + n, name: 'Bar 42', busy_2h: 0, promo_name: null, fresh_product_name: null, logo_url: null, ...x })
const one = async (x: object) => (await generateColdStartCards([shop(x)]))[0]?.card_text
beforeEach(() => { n++; h.calls = 0; h.say = () => ({ cards: [] }) })

describe('cold-start cards', () => {
  it('nothing true to say: no card and no model call', async () => { expect(await generateColdStartCards([shop({ busy_2h: 2 })])).toEqual([]); expect(h.calls).toBe(0) })
  it('busy is said without the number, and the number is not given to the model', async () => {
    let sent = ''; h.say = f => { sent = f; return { cards: [] } }
    expect(await one({ busy_2h: 37 })).toBe('Bar 42 is busy right now.'); expect(sent).not.toContain('37')
  })
  it.each([['a number nobody gave it', '50 people love Bar 42', false], ['a number in the shop’s name', 'Bar 42 is humming tonight', true], ['nothing', '  ', false]])('the model’s words with %s', async (_n, text, used) => {
    h.say = () => ({ cards: [{ business_id: 'b' + n, text }] }); expect((await one({ busy_2h: 9 })) === text).toBe(used)
  })
  it('the model being down leaves the plain sentence', async () => { h.say = () => { throw new Error('down') }; expect(await one({ promo_name: 'Two for one' })).toBe('Bar 42 has a live offer on: Two for one.') })
  it('the same facts are worded once an hour; three cards at most', async () => {
    const many = [1, 2, 3, 4].map(i => shop({ business_id: 'x' + n + i, fresh_product_name: 'Scone' }))
    expect(await generateColdStartCards(many)).toHaveLength(3); await generateColdStartCards(many); expect(h.calls).toBe(1)
  })
})
