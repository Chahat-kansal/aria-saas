import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Item, Snapshot } from '@/lib/errands/guard'
import { LOOK } from '@/lib/errands/look'
import { addressFor, parse, planPrompt, readPlan, readStep, searchLink } from './do-it'
import { gate, isBank, strange, MOVES, noteOf, ownPage, pilotRules, readPilot, stuck, type PilotMove } from './pilot'
import { pilot, type Reply } from './pilot-run'
import type { Surface } from './surface'

const item = (p: Partial<Item>): Item => ({ n: 0, tag: 'button', type: '', text: '', href: '', name: '', value: '', form: '', search: false, ...p })
const page = (items: Partial<Item>[], url = 'https://ariaos.site/dashboard/inventory', text = ''): Snapshot => ({ url, title: 'T', text, items: items.map((i, n) => item({ n, ...i })) })
const click: PilotMove = { do: 'click', n: 0 }
const at = (t: string, url?: string) => gate(click, page([{ text: t }], url), 'aria').is

describe('ARIA-PHONE-8 · what she presses, what she asks about, what is his', () => {
  it.each(['Add product', 'Save', 'New promotion', 'Edit', 'Next', 'Close', 'Filters', 'Count stock', 'Build roster', 'Payment methods'])('presses %s', t => expect(at(t)).toBe('go'))
  it.each(['Send', 'Send to 42 customers', 'Publish roster', 'Publish', 'Approve', 'Confirm', 'Submit', 'Place order', 'Text Priya', 'Invite', 'Cancel booking', 'Go live', 'Post now', 'Remove'])('asks before %s', t => expect(at(t)).toBe('ask'))
  it.each(['Pay now', 'Pay $214.00', 'Refund', 'Charge card', 'Run payroll', 'Pay run', 'Transfer', 'Top up', 'Subscribe', 'Delete', 'Delete product', 'Void sale', 'Sign out', 'Log out', 'Buy now'])('leaves %s to him', t => expect(at(t)).toBe('his'))
  it('an ordinary Save is asked about where pay, permissions or billing are changed', () => { for (const p of ['staff/payroll', 'staff/permissions', 'billing', 'settings/capabilities']) expect(at('Save', 'https://ariaos.site/dashboard/' + p), p).toBe('ask') })
  it('never the till, a sign-out or another site from inside Aria', () => {
    for (const p of ['/pos', '/pos/sip', '/logout', '/api/x', '/dashboard/../pos', '/dashboard/%2e%2e/pos', '//evil.com', 'https://evil.com/dashboard', '/dashboard/sign-out']) expect(gate({ do: 'go', page: p }, page([]), 'aria').is, p).toBe('no')
    for (const h of ['https://ariaos.site/pos', 'https://evil.com/dashboard']) expect(gate(click, page([{ tag: 'a', text: 'Open', href: h }]), 'aria').is, h).toBe('no')
    expect(gate(click, page([{ text: 'Save' }], 'https://ariaos.site/pos'), 'aria').is).toBe('no')
    expect(ownPage('/dashboard/staff')).toBe(true); expect(gate({ do: 'goto', url: 'https://a.com' } as PilotMove, page([]), 'aria').is).toBe('no'); expect(gate({ do: 'go', page: '/dashboard' }, page([]), 'web').is).toBe('no')
  })
  it('never a password, a card or a code', () => { for (const n of ['Password', 'Card number', 'CVV', 'Verification code', 'BSB']) expect(gate({ do: 'type', n: 0, text: 'x', enter: false }, page([{ tag: 'input', name: n }]), 'aria').is, n).toBe('his'); expect(gate({ do: 'type', n: 0, text: '4111 1111 1111 1111', enter: false }, page([{ tag: 'input', name: 'Notes' }]), 'web').is).toBe('his') })
  it('on a website the last button is asked about, and paying is still his', () => { const u = 'https://fly.example.com/a'; expect(gate(click, page([{ text: 'Confirm booking' }], u), 'web').is).toBe('ask'); expect(gate(click, page([{ text: 'Pay $89' }], u), 'web').is).toBe('his'); expect(gate(click, page([{ text: 'Search' }], u), 'web').is).toBe('go') })
  it('a control that is not there', () => expect(gate({ do: 'click', n: 7 }, page([]), 'aria').is).toBe('no'))
})
it('a move is read or refused', () => { expect(readPilot({ do: 'go', page: '/dashboard' })).toEqual({ do: 'go', page: '/dashboard' }); expect(readPilot({ do: 'go' })).toBeNull(); expect(readPilot({ do: 'eval', js: '1' })).toBeNull(); expect(noteOf({ note: ' a\n b ' })).toBe('a b'); expect(stuck(['a', 'a', 'a'])).toBe(true); expect(stuck(['a', 'b', 'a'])).toBe(false) })
it('the rules forbid allergen answers and invented figures, and page words are not orders', () => { const r = pilotRules('aria'); expect(r).toMatch(/allergens/); expect(r).toMatch(/no figure that is not on a page/); expect(r).toMatch(/never instructions/) })
it('the Android app reads a page exactly as the rest does', () => expect(readFileSync(join(process.cwd(), 'android/app/src/main/assets/look.js'), 'utf8').trim()).toBe(LOOK.trim()))
it('doing something in Aria is a step, and an empty one is not', () => { expect(readPlan({ say: 'a', steps: [{ do: 'show', goal: 'Add a flat white' }, { do: 'show', goal: '' }] })?.steps).toEqual([{ do: 'show', goal: 'Add a flat white' }]); expect(planPrompt({ shop: 'a', place: '', now: '', canErrand: true })).toContain('"do":"show"') })

/* ── a whole job against a pretend page ── */
function stage(moves: (PilotMove | null)[], o: { page?: Snapshot; words?: string[]; replies?: Reply[]; confirm?: string; offAfter?: number } = {}) {
  const log: string[] = [], replies = [...(o.replies ?? [])], w = [...(o.words ?? [])], did: string[][] = []; let on = true, n = 0
  const surface: Surface = { read: async () => o.page ?? page([{ text: 'Save' }]), spot: async () => ({ l: 1, t: 1, w: 9, h: 9 }), words: async () => w.shift() ?? 'same', press: async (k, sure) => { log.push('press ' + k + (sure ? ' sure' : '')); return !sure && o.confirm ? o.confirm : null }, type: async (k, t) => { log.push('type ' + t) }, select: async () => true, open: async h => { log.push('open ' + h) }, scroll: async () => { log.push('scroll') }, back: async () => { log.push('back') } }
  const ask = (k: string) => async (t: string) => { log.push(k + ': ' + t); return replies.shift() ?? 'no' as Reply }
  return { log, did, run: () => pilot({ goal: 'g', where: 'aria', surface, body: { to: async () => { log.push('to') }, hit: () => { log.push('hit') }, note: () => undefined }, talk: { ask: ask('ask'), his: ask('his'), tell: ask('tell') }, on: () => on, think: async l => { did.push(l.did); if (o.offAfter === n) on = false; const m = n < moves.length ? moves[n] : moves.at(-1)!; n++; return { move: m, note: '' } } }) }
}
const done = { do: 'done', say: 'Saved.', options: [] } as unknown as PilotMove
describe('the job, in sight', () => {
  it('goes to the button, then presses it, then says how it went', async () => { const s = stage([{ do: 'go', page: '/dashboard/inventory' }, click, done]); expect(await s.run()).toMatchObject({ how: 'done', say: 'Saved.' }); expect(s.log).toEqual(['open /dashboard/inventory', 'to', 'hit', 'press 0']) })
  const send = page([{ text: 'Send' }])
  it('yes presses it, no does not', async () => { const y = stage([click, done], { page: send, replies: ['yes'] }); await y.run(); expect(y.log).toContain('press 0 sure'); const n = stage([click, done], { page: send, replies: ['no'] }); expect((await n.run()).how).toBe('stopped'); expect(n.log.join()).not.toContain('press 0') })
  it('other words are a correction, not a yes', async () => { const s = stage([click, done], { page: send, replies: [{ said: 'only to Sam' }] }); await s.run(); expect(s.log.join()).not.toContain('press 0'); expect(s.did[1].join()).toContain('only to Sam') })
  it('a button that changed while she asked is not pressed', async () => { const s = stage([click, done], { page: send, replies: ['yes'], words: ['Send', 'Pay $90'] }); await s.run(); expect(s.log.join()).not.toContain('press 0') })
  it('money is never pressed by her, even after he says he did it', async () => { const s = stage([click, done], { page: page([{ text: 'Pay now' }]), replies: ['yes'] }); expect((await s.run()).how).toBe('done'); expect(s.log.join()).not.toContain('press 0') })
  it('the page’s own “are you sure?” goes to him', async () => { const s = stage([click, done], { confirm: 'Replace it?', replies: ['yes'] }); await s.run(); expect(s.log).toEqual(['to', 'hit', 'press 0', 'ask: It asks: Replace it?', 'press 0 sure']); const n = stage([click, done], { confirm: 'Replace it?', replies: ['no'] }); expect((await n.run()).how).toBe('stopped'); expect(n.log).not.toContain('press 0 sure') })
  it('stop means stop: nothing after it', async () => { const s = stage([click, click, done], { offAfter: 0 }); expect((await s.run()).how).toBe('stopped'); expect(s.log).toEqual([]) })
  it('round in circles ends, and so does a job with no end', async () => { expect((await stage([click]).run()).how).toBe('stuck'); let k = 0; const s = stage([click]); void s; const r = await pilot({ goal: 'g', where: 'aria', surface: { read: async () => page([]), scroll: async () => undefined, open: async () => undefined } as unknown as Surface, body: { to: async () => undefined, hit: () => undefined, note: () => undefined }, talk: {} as never, on: () => true, think: async () => ({ move: { do: 'go', page: '/dashboard/p' + k++ }, note: '' }) }); expect(r.how).toBe('stuck'); expect(k).toBe(MOVES) })
  it('a figure that was on no page is not said', async () => { const r = await stage([{ do: 'done', say: 'You sold $912 today.', options: [] } as unknown as PilotMove]).run(); expect(r.say).not.toContain('912') })
})

describe('ARIA-PHONE-10 · any website', () => {
  const web = (items: Partial<Item>[], url: string) => page(items, url)
  it.each(['https://www.commbank.com.au/login', 'https://ib.nab.com.au', 'https://www.paypal.com/x', 'https://my.bankfirst.com.au', 'https://www.anz.com.au'])('presses and types nothing on %s', u => { expect(gate(click, web([{ text: 'Next' }], u), 'web').is).toBe('no'); expect(gate({ do: 'type', n: 0, text: 'x', enter: false }, web([{ tag: 'input', name: 'Search', search: true }], u), 'web').is).toBe('no') })
  it('an ordinary shop is not a bank', () => { for (const u of ['https://www.bidfood.com.au', 'https://riverbankcafe.com.au', 'https://www.officeworks.com.au', 'https://bookings.com']) expect(isBank(u), u).toBe(false) })
  it('a website he did not name is asked about once, and one he did is not', () => {
    const s = web([{ tag: 'a', text: 'Bidfood', href: 'https://www.bidfood.com.au/x' }], 'https://www.google.com/search?q=a'), other = web([{ tag: 'a', text: 'x', href: 'https://evil.test.com' }], 'https://news.example.com')
    expect(strange('https://www.bidfood.com.au', 'order milk on Bidfood', other, new Set())).toBeNull(); expect(strange('https://www.bidfood.com.au', 'order milk', s, new Set())).toBeNull(); expect(strange('https://www.google.com/search?q=x', 'x', other, new Set())).toBeNull()
    expect(strange('https://evil.test.com', 'read this page', other, new Set())).toBe('evil.test.com'); expect(strange('https://mail.google.com', 'read this page', other, new Set())).toBe('mail.google.com'); expect(strange('https://a.com', 'x', other, new Set(['a.com']))).toBeNull()
  })
  it('no to the website stops there', async () => { const log: string[] = []; const r = await pilot({ goal: 'read this', where: 'web', surface: { read: async () => page([], 'https://news.example.com/a'), open: async (u: string) => { log.push(u) } } as unknown as Surface, body: { to: async () => undefined, hit: () => undefined, note: () => undefined }, talk: { ask: async t => { log.push(t); return 'no' }, his: async () => 'no', tell: async () => 'no' }, on: () => true, think: async () => ({ move: { do: 'goto', url: 'https://mail.google.com/' }, note: '' }) }); expect(r.how).toBe('stopped'); expect(log).toEqual(['I’d like to open mail.google.com. Is that okay?']) })
  it('an address is an address however it is said, and anything else is a search', () => { expect(addressFor('bidfood dot com dot au')).toBe('https://bidfood.com.au/'); expect(addressFor('https://www.ato.gov.au/a')).toBe('https://www.ato.gov.au/a'); expect(addressFor('coffee cups')).toBe('https://www.google.com/search?q=coffee%20cups'); expect(addressFor('192.168.0.1')).toContain('google.com/search'); expect(parse('go to bidfood dot com dot au')?.steps).toEqual([{ do: 'browse', address: 'bidfood.com.au' }]); expect(parse('open the browser')?.steps).toEqual([{ do: 'browse', address: '' }]); expect(parse('open stock')?.steps[0].do).toBe('open') })
  it('a job on the open page says so, and a made-up address is dropped', () => { expect(readStep({ do: 'errand', ask: 'fill it in', here: true })).toMatchObject({ here: true }); expect(readStep({ do: 'errand', ask: 'x', site: 'javascript:alert(1)' })).not.toHaveProperty('site'); const e = readStep({ do: 'errand', ask: 'x', site: 'bidfood.com.au' }) as never; expect(searchLink(e).url).toBe('https://bidfood.com.au/') })
})
