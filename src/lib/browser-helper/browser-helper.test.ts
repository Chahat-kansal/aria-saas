import { describe, it, expect } from 'vitest'
import {
  blockRequest, hostAllowed, isSubmitLike, normaliseSiteDomain, planCartFill, publicPlan, refuseIfSubmitLike, scrubSecrets,
  validateSiteConfig, siteKey, type SiteConfig,
} from './guard'
import { executePlan, linesFromDraft, runCartFill, type PageLike, type RequestLike } from './runner'
import { resolveBrowserProvider, createRemoteSession } from './providers'

const SITE: SiteConfig = {
  domain: 'shop.bidfood.example.com.au', label: 'Bidfood', login_url: 'https://shop.bidfood.example.com.au/login',
  search_url: 'https://shop.bidfood.example.com.au/search?q={query}', cart_url: 'https://shop.bidfood.example.com.au/cart',
  username: 'owner@sip.example', permission: 'allow',
}
const PASSWORD = 'Hunter2-supplier-pw!'

/** A fake page: buttons by selector with their text; records every click and navigation. */
function fakePage(buttons: Record<string, { text: string; href?: string; type?: string }>, byText: Record<string, string> = {}) {
  const clicks: string[] = []
  const typed: Array<[string, string]> = []
  const gotos: string[] = []
  let handler: ((r: RequestLike) => void) | null = null
  const fire = (url: string, nav = true) => {
    const res = { aborted: false }
    handler?.({ url: () => url, isNavigationRequest: () => nav, abort: () => { res.aborted = true }, continue: () => undefined })
    return res.aborted
  }
  const page: PageLike = {
    goto: async u => { gotos.push(u); fire(u) },
    url: () => gotos[gotos.length - 1] ?? '',
    setRequestInterception: async () => undefined,
    on: (_e, fn) => { handler = fn },
    type: async (s, t) => { typed.push([s, t]) },
    inspect: async s => buttons[s] ? { text: buttons[s].text, href: buttons[s].href ?? null, type: buttons[s].type ?? null, formAction: null } : null,
    findByText: async re => Object.entries(byText).find(([t]) => re.test(t))?.[1] ?? null,
    click: async s => { clicks.push(s) },
    setValue: async () => true,
    waitForNavigation: async () => null,
  }
  return { page, clicks, typed, gotos, fire }
}

describe('PARITY-14+15 P3 — the guard', () => {
  it('recognises submit/pay controls and URLs, and not add-to-cart', () => {
    for (const t of ['Checkout', 'Proceed to checkout', 'Place order', 'Pay now', 'Confirm order', 'Buy now', 'Submit order']) expect(isSubmitLike(t)).toBe(true)
    for (const t of ['Add to cart', 'Add', 'Add to basket', 'Sign in', 'Update quantity']) expect(isSubmitLike(t)).toBe(false)
    expect(isSubmitLike('Next', '/checkout/step-1')).toBe(true)
  })
  it('refuses a submit-like control on every step, even sign-in', () => {
    expect(() => refuseIfSubmitLike({ text: 'Place order', href: null, type: 'submit', formAction: null }, 'add_line')).toThrow(/never presses/)
    expect(() => refuseIfSubmitLike({ text: 'Continue', href: null, type: 'submit', formAction: 'https://x/checkout' }, 'login_submit')).toThrow(/never presses/)
    expect(() => refuseIfSubmitLike({ text: 'Sign in', href: null, type: 'submit', formAction: null }, 'login_submit')).not.toThrow()
  })
  it('allow-list: only the site and its subdomains, https only; IPs/localhost refused as sites', () => {
    expect(hostAllowed('https://cdn.shop.bidfood.example.com.au/x', SITE.domain)).toBe(true)
    expect(hostAllowed('https://evil.example.com/shop.bidfood.example.com.au', SITE.domain)).toBe(false)
    expect(hostAllowed('http://shop.bidfood.example.com.au/', SITE.domain)).toBe(false)
    expect(normaliseSiteDomain('https://Shop.Example.com.au/login')).toBe('shop.example.com.au')
    expect(normaliseSiteDomain('localhost')).toBeNull()
    expect(normaliseSiteDomain('10.0.0.1')).toBeNull()
    expect(siteKey('shop.example.com.au')).toBe('browser_site_shop_example_com_au')
  })
  it('network guard: off-site navigation always blocked; checkout/payment blocked once signed in', () => {
    expect(blockRequest('https://phish.example.net/', true, SITE.domain, false)).toBe('off-site navigation')
    expect(blockRequest('https://shop.bidfood.example.com.au/checkout', true, SITE.domain, true)).toBe('checkout/payment request')
    expect(blockRequest('https://shop.bidfood.example.com.au/api/cart/add', false, SITE.domain, true)).toBeNull()
  })
  it('config validation refuses a checkout cart_url and an off-site login page', () => {
    expect(validateSiteConfig({ ...SITE, cart_url: 'https://shop.bidfood.example.com.au/checkout' }).ok).toBe(false)
    expect(validateSiteConfig({ ...SITE, login_url: 'https://accounts.other.com/login' }).ok).toBe(false)
    expect(validateSiteConfig(SITE).ok).toBe(true)
  })
  it('the plan ends in STOP and has no submit-order step; the logged plan never carries the password', () => {
    const plan = planCartFill(SITE, [{ name: 'Milk 2L', sku: 'MLK2', barcode: null, qty: 6 }])
    expect(plan[plan.length - 1]).toEqual({ kind: 'stop', reason: 'before_checkout', cartUrl: SITE.cart_url })
    expect(plan.map(p => p.kind)).not.toContain('submit_order')
    expect(JSON.stringify(plan)).not.toContain(PASSWORD)
    expect(JSON.stringify(publicPlan(plan))).toContain('(from the vault)')
  })
  it('scrubSecrets removes the raw and URL-encoded password', () => {
    expect(scrubSecrets('x ' + PASSWORD + ' y ' + encodeURIComponent(PASSWORD), [PASSWORD])).toBe('x ••• y •••')
  })
  it('order lines: approved quantities only; 0 is reported, never ordered', () => {
    const r = linesFromDraft([{ product_name: 'Milk', suggested_qty: 6 }, { product_name: 'Chai', suggested_qty: 0 }, { product_name: 'Oat', manual_qty: 3, suggested_qty: 0 }])
    expect(r.lines.map(l => [l.name, l.qty])).toEqual([['Milk', 6], ['Oat', 3]])
    expect(r.skipped[0].name).toBe('Chai')
  })
})

describe('executePlan — STOPS BEFORE SUBMIT on a real-shaped page', () => {
  const plan = planCartFill(SITE, [{ name: 'Milk 2L', sku: 'MLK2', barcode: null, qty: 6 }, { name: 'Cups', sku: null, barcode: null, qty: 2 }])
  const login = { 'form:has(input[type=password]) [type=submit], form:has(input[type=password]) button': { text: 'Sign in', type: 'submit' } }

  it('adds to cart, ends on the cart page, and never clicks checkout', async () => {
    const f = fakePage({ ...login, '#add': { text: 'Add to cart' }, '#checkout': { text: 'Checkout', href: '/checkout' } }, { 'Add to cart': '#add', Checkout: '#checkout' })
    const blocked: string[] = []
    const r = await executePlan(f.page, SITE, plan, PASSWORD, blocked)
    expect(r.map(x => x.result)).toEqual(['added', 'added'])
    expect(f.clicks).not.toContain('#checkout')
    expect(f.gotos[f.gotos.length - 1]).toBe(SITE.cart_url)
  })
  it('when the only matching button would place the order, it is REFUSED, not clicked', async () => {
    const f = fakePage({ ...login, '#buy': { text: 'Add & place order', type: 'submit' } }, { 'Add & place order': '#buy' })
    const r = await executePlan(f.page, SITE, plan, PASSWORD, [])
    expect(r.every(x => x.result === 'refused')).toBe(true)
    expect(f.clicks).not.toContain('#buy')
  })
  it('a checkout navigation after sign-in is aborted at the network layer', async () => {
    const f = fakePage({ ...login, '#add': { text: 'Add to cart' } }, { 'Add to cart': '#add' })
    const blocked: string[] = []
    await executePlan(f.page, SITE, plan, PASSWORD, blocked)
    expect(f.fire('https://shop.bidfood.example.com.au/checkout/pay')).toBe(true)
    expect(f.fire('https://elsewhere.example.org/')).toBe(true)
    expect(blocked.length).toBe(2)
  })
  it('the password is typed only into the password field', async () => {
    const f = fakePage({ ...login, '#add': { text: 'Add to cart' } }, { 'Add to cart': '#add' })
    await executePlan(f.page, SITE, plan, PASSWORD, [])
    expect(f.typed.filter(([, v]) => v === PASSWORD).map(([s]) => s)).toEqual(['input[type=password]'])
  })
})

/** Minimal fake db for runCartFill: purchase_order_drafts + aria_action_log. */
function fakeDb(draft: Record<string, unknown> | null) {
  const log: Array<Record<string, unknown>> = []
  const api = {
    log,
    from(table: string) {
      const filters: Record<string, unknown> = {}
      let op: 'select' | 'insert' | 'update' = 'select'
      let payload: Record<string, unknown> = {}
      const q: Record<string, unknown> = {
        select: () => q, eq: (k: string, v: unknown) => { filters[k] = v; return q }, order: () => q, limit: () => q,
        insert: (p: Record<string, unknown>) => { op = 'insert'; payload = p; return q },
        update: (p: Record<string, unknown>) => { op = 'update'; payload = p; return q },
        maybeSingle: async () => {
          if (table === 'purchase_order_drafts') return { data: draft && draft.business_id === filters.business_id && draft.id === filters.id ? draft : null, error: null }
          if (op === 'insert') { const row = { id: 'run-1', ...payload }; log.push(row); return { data: row, error: null } }
          return { data: null, error: null }
        },
        then: (res: (v: unknown) => void) => {
          if (op === 'update') { const row = log.find(r => r.id === filters.id); if (row) Object.assign(row, payload) }
          res({ data: null, error: null })
        },
      }
      return q
    },
  }
  return api
}

describe('runCartFill — gates, and the password never leaves', () => {
  const BIZ = 'b1'
  const draft = { id: '11111111-1111-1111-1111-111111111111', business_id: BIZ, status: 'approved', items: [{ product_name: 'Milk 2L', sku: 'MLK2', suggested_qty: 6 }] }
  const base = (over: Record<string, unknown> = {}) => ({
    capability: async () => true, loadSite: async () => SITE, loadPassword: async () => PASSWORD,
    session: async () => ({ provider: 'steel' as const, id: 's1', connectUrl: 'wss://x', liveViewUrl: 'https://live.example/s1' }),
    connect: async () => {
      const f = fakePage({ 'form:has(input[type=password]) [type=submit], form:has(input[type=password]) button': { text: 'Sign in', type: 'submit' }, '#add': { text: 'Add to cart' } }, { 'Add to cart': '#add' })
      return { newPage: async () => f.page, disconnect: async () => undefined }
    },
    ...over,
  })

  it('capability off → refused, nothing recorded, no browser', async () => {
    const db = fakeDb(draft)
    const o = await runCartFill({ businessId: BIZ, userId: 'u', draftId: draft.id, domain: SITE.domain }, base({ db, capability: async () => false }) as never)
    expect(o.status).toBe('refused'); expect(o.message).toMatch(/turned off/); expect(db.log).toHaveLength(0)
  })
  it('a site set to Never is refused (L4)', async () => {
    const o = await runCartFill({ businessId: BIZ, userId: 'u', draftId: draft.id, domain: SITE.domain }, base({ db: fakeDb(draft), loadSite: async () => ({ ...SITE, permission: 'never' }) }) as never)
    expect(o.status).toBe('refused')
  })
  it('an order that is not approved is refused', async () => {
    const o = await runCartFill({ businessId: BIZ, userId: 'u', draftId: draft.id, domain: SITE.domain }, base({ db: fakeDb({ ...draft, status: 'pending_approval' }) }) as never)
    expect(o.status).toBe('refused'); expect(o.message).toMatch(/approved/)
  })
  it('another business cannot run this business\'s order', async () => {
    const o = await runCartFill({ businessId: 'other', userId: 'u', draftId: draft.id, domain: SITE.domain }, base({ db: fakeDb(draft) }) as never)
    expect(o.status).toBe('refused')
  })
  it('happy path: stops before checkout, hands over the live view, and the password is in neither the outcome nor the run record', async () => {
    const db = fakeDb(draft)
    const o = await runCartFill({ businessId: BIZ, userId: 'u', draftId: draft.id, domain: SITE.domain }, base({ db }) as never)
    expect(o.status).toBe('stopped_before_checkout')
    expect(o.live_view_url).toBe('https://live.example/s1')
    expect(o.lines[0].result).toBe('added')
    expect(JSON.stringify(o)).not.toContain(PASSWORD)
    expect(JSON.stringify(db.log)).not.toContain(PASSWORD)
    expect((db.log[0].after_state as { status: string }).status).toBe('stopped_before_checkout')
  })
  it('an error message that echoes the password is scrubbed', async () => {
    const db = fakeDb(draft)
    const o = await runCartFill({ businessId: BIZ, userId: 'u', draftId: draft.id, domain: SITE.domain }, base({ db, connect: async () => { throw new Error('login failed for pw=' + PASSWORD) } }) as never)
    expect(o.status).toBe('failed')
    expect(o.message).toContain('•••')
    expect(JSON.stringify(o) + JSON.stringify(db.log)).not.toContain(PASSWORD)
  })
})

describe('providers — inert until a key is set', () => {
  it('no key → no provider, and createRemoteSession refuses without calling out', async () => {
    expect(resolveBrowserProvider({})).toBeNull()
    let called = false
    await expect(createRemoteSession({}, (async () => { called = true; return new Response('{}') }) as typeof fetch)).rejects.toThrow(/Connect Browserbase/)
    expect(called).toBe(false)
  })
  it('picks the keyed provider; an explicit choice without its key is none', () => {
    expect(resolveBrowserProvider({ STEEL_API_KEY: 'k' })).toBe('steel')
    expect(resolveBrowserProvider({ BROWSERBASE_API_KEY: 'k', STEEL_API_KEY: 'k' })).toBe('browserbase')
    expect(resolveBrowserProvider({ ARIA_BROWSER_PROVIDER: 'steel', BROWSERBASE_API_KEY: 'k' })).toBeNull()
  })
  it('Steel session → connect url + live view from the documented fields', async () => {
    const f = (async () => new Response(JSON.stringify({ id: 's', websocketUrl: 'wss://connect.steel.dev/?t=1', debugUrl: 'https://steel/debug' }), { status: 201 })) as typeof fetch
    const s = await createRemoteSession({ STEEL_API_KEY: 'k' }, f)
    expect(s).toEqual({ provider: 'steel', id: 's', connectUrl: 'wss://connect.steel.dev/?t=1', liveViewUrl: 'https://steel/debug' })
  })
})
