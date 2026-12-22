// @vitest-environment jsdom
/** TILL-FIX-1 P3 — no sale leaves the till's device until the server has it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bodyFor, createUnsavedSales, readAnswer, toShow, UNSAVED_PREFIX, type AfterSaleContext } from './unsaved-sales'

const after = (over: Partial<AfterSaleContext> = {}): AfterSaleContext => ({ business_id: 'b1', receipt_id: 'TEMP-1', total: 5, item_count: 1, payment_method: 'card', customer: null, served_by: null, outlet_id: null, table_label: null, redemption: null, ...over })
const ok = () => Promise.resolve(new Response(JSON.stringify({ sale: { id: 's1' } })))
const no = (status: number, error: string) => () => Promise.resolve(new Response(JSON.stringify({ error }), { status }))
let send: ReturnType<typeof vi.fn>, afterSave: ReturnType<typeof vi.fn>, biz: string | null
const make = () => createUnsavedSales({ send: send as never, afterSave: afterSave as never, currentBusiness: () => biz })
const stored = () => Object.keys(localStorage).filter(k => k.startsWith(UNSAVED_PREFIX))
const flush = () => vi.advanceTimersByTimeAsync(0)
let u: ReturnType<typeof make>
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); biz = 'b1'; send = vi.fn(ok); afterSave = vi.fn(async () => {}) ; u = make(); u.start() })
afterEach(() => { u.stop(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('sending', () => {
  it('is on the device before the request goes out, in the same tick', () => {
    send = vi.fn(() => { expect(stored().length).toBe(1); return new Promise(() => {}) }); u = make()
    u.add('k', '{"a":1}', after())
    expect(send).toHaveBeenCalledWith('{"a":1}')
  })
  it('saved: the after-sale steps run once and the device is clean', async () => {
    u.add('k', '{}', after()); await flush()
    expect(afterSave).toHaveBeenCalledTimes(1); expect(stored()).toEqual([]); expect(toShow(u.all())).toEqual([])
  })
  it('refused: kept with its reason, not retried by itself, sent again only when asked', async () => {
    send.mockImplementation(no(403, 'Discount of 20% exceeds your limit of 10%'))
    u.add('k', '{}', after()); await flush()
    expect(u.all()[0]).toMatchObject({ state: 'refused', reason: 'Discount of 20% exceeds your limit of 10%' })
    await vi.advanceTimersByTimeAsync(3_600_000); u.retryNow(false)
    expect(send).toHaveBeenCalledTimes(1); expect(stored().length).toBe(1)
    send.mockImplementation(ok); u.retryNow(true); await flush()
    expect(stored()).toEqual([])
  })
  it('server problem or no connection: tries again by itself, further and further apart, and never gives up', async () => {
    send.mockImplementation(no(500, 'x')); u.add('k', '{}', after())
    await vi.advanceTimersByTimeAsync(120_000)
    const early = send.mock.calls.length
    await vi.advanceTimersByTimeAsync(24 * 3_600_000)
    expect(early).toBeGreaterThan(3); expect(send.mock.calls.length).toBeGreaterThan(1_000); expect(stored().length).toBe(1)
    send.mockImplementation(ok); await vi.advanceTimersByTimeAsync(65_000)
    expect(stored()).toEqual([])
  })
  it('no answer: shown after 20 s; a late "saved" from the first try and a retry together run the steps once', async () => {
    let late: (r: Response) => void = () => {}
    send.mockImplementationOnce(() => new Promise(r => { late = r }))
    u.add('k', '{}', after())
    await vi.advanceTimersByTimeAsync(19_000); expect(toShow(u.all())).toEqual([])
    await vi.advanceTimersByTimeAsync(1_500); expect(toShow(u.all())).toHaveLength(1)
    u.retryNow(true); late(new Response(JSON.stringify({ sale: { id: 's1' } }))); await flush()
    expect(afterSave).toHaveBeenCalledTimes(1); expect(stored()).toEqual([])
  })
  it('the steps after a sale lost the connection: they run again, the sale is not sent again', async () => {
    afterSave.mockRejectedValueOnce(new Error('offline')); vi.spyOn(console, 'error').mockImplementation(() => {})
    u.add('k', '{}', after()); await flush()
    expect(toShow(u.all())[0].reason).toMatch(/The sale is saved/)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(afterSave).toHaveBeenCalledTimes(2); expect(send).toHaveBeenCalledTimes(1); expect(stored()).toEqual([])
  })
})

describe('kept', () => {
  it('survives a reload, and says when it was sold', async () => {
    send.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    u.add('k', '{"idempotency_key":"k"}', after()); await flush(); u.stop()
    send = vi.fn(ok); u = make(); u.start(); await vi.advanceTimersByTimeAsync(6_000)
    expect(JSON.parse(send.mock.calls[0][0])).toEqual({ idempotency_key: 'k', queued_at: expect.stringMatching(/^\d{4}-/) })
    expect(stored()).toEqual([])
  })
  it('waits while the till is on another business', async () => {
    send.mockImplementation(no(500, 'x')); u.add('k', '{}', after()); await flush(); biz = 'b2'
    await vi.advanceTimersByTimeAsync(600_000); u.retryNow(true)
    expect(send).toHaveBeenCalledTimes(1)
    biz = 'b1'; u.tick(); expect(send).toHaveBeenCalledTimes(2)
  })
  it('a device that cannot store still shows and resends the sale', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    send.mockImplementation(no(500, 'x')); u.add('k', '{}', after()); await flush()
    expect(toShow(u.all())).toHaveLength(1)
    send.mockImplementation(ok); u.retryNow(true); await flush(); expect(u.all()).toEqual([])
  })
})

describe('reading the answer', () => {
  it.each([[200, { sale: { id: 's' } }, 'saved'], [200, null, 'waiting'], [200, { sale: null }, 'waiting'], [400, { error: 'x' }, 'refused'], [403, {}, 'refused'], [401, {}, 'waiting'], [409, {}, 'waiting'], [429, {}, 'waiting'], [503, null, 'waiting']])('%i %j is %s', (s, d, kind) => expect(readAnswer(s as number, d).kind).toBe(kind))
  it('the first send is untouched', () => expect(bodyFor({ body: '{"a":1}', attempts: 0, sold_at: 'x' })).toBe('{"a":1}'))
})
