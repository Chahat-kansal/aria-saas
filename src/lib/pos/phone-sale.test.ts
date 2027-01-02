// @vitest-environment jsdom
// TILL-STALL — the phone till and a slow server: nobody waits, nothing is lost, nothing is sold twice.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queueSaleV2, readQueue, settledQueue, writeQueue } from '@/lib/pos-offline'
import { WAIT_MS, dueNow, readyToSend, sellFromPhone, wasRefused } from './phone-sale'

const body = { business_id: 'b', session_id: null, items: [], payment_method: 'cash', subtotal: 5, tax_amount: 0.45, discount_amount: 0, total_amount: 5, cash_tendered: 5, change_given: 0, customer_id: null } as never
const refs = () => readQueue().map(s => s.ref), yes = () => new Response('{}'), no = () => new Response('{}', { status: 500 })
beforeEach(() => { localStorage.clear(); vi.useFakeTimers() }); afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })
const late = () => { let say!: (r: Response) => void; const p = new Promise<Response>(r => { say = r }); return { send: () => p, say } }

describe('selling from the phone', () => {
  it('the sale is on the phone before it is sent, and off it when the server has it', async () => {
    const seen: string[][] = []
    expect(await sellFromPhone({ ref: 'a', body, keyed: true, send: async () => { seen.push(refs()); return yes() } })).toBe('saved')
    expect(seen).toEqual([['a']]); expect(refs()).toEqual([])
  })
  it('a server that does not answer: the cashier moves on after 8 seconds and the sale is still here', async () => {
    const l = late(), p = sellFromPhone({ ref: 'b', body, keyed: true, send: l.send }); let done = ''; void p.then(r => { done = r })
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1); expect(done).toBe(''); await vi.advanceTimersByTimeAsync(2); expect(done).toBe('kept'); expect(refs()).toEqual(['b'])
    expect(readyToSend(readQueue())).toEqual([]) // its first try is still out: not sent beside itself
    l.say(no()); await vi.advanceTimersByTimeAsync(0); expect(readyToSend(readQueue()).map(s => s.ref)).toEqual(['b'])
  })
  it('a yes that comes late takes it off the list and says so, once', async () => {
    const l = late(), savedLate = vi.fn(), p = sellFromPhone({ ref: 'c', body, keyed: true, send: l.send, savedLate }); await vi.advanceTimersByTimeAsync(WAIT_MS + 1); expect(await p).toBe('kept')
    queueSaleV2('next', body); l.say(yes()); await vi.advanceTimersByTimeAsync(0); expect(refs()).toEqual(['next']); expect(savedLate).toHaveBeenCalledTimes(1)
  })
  it('no signal, or a no: kept at once', async () => {
    expect(await sellFromPhone({ ref: 'd', body, keyed: true, send: async () => { throw new TypeError('Failed to fetch') } })).toBe('kept')
    expect(await sellFromPhone({ ref: 'e', body, keyed: true, send: async () => no() })).toBe('kept'); expect(refs()).toEqual(['d', 'e'])
  })
  it('when the phone cannot hold it, or the shop is not known yet, it waits for the answer as before', async () => {
    for (const keyed of [true, false]) {
      const put = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
      const l = late(), p = sellFromPhone({ ref: 'f', body, keyed, send: l.send }); let done = ''; void p.then(r => { done = r })
      await vi.advanceTimersByTimeAsync(60_000); expect(done).toBe(''); l.say(yes()); await vi.advanceTimersByTimeAsync(0); expect(done).toBe('saved'); put.mockRestore()
    }
  })
  it('a sale that lands while a retry is out is not put back on the list', async () => {
    queueSaleV2('old', body); const l = late(), p = sellFromPhone({ ref: 'g', body, keyed: true, send: l.send }), sentFrom = readyToSend(readQueue())
    l.say(yes()); await p; writeQueue(settledQueue(sentFrom, ['old'], [])); expect(refs()).toEqual([])
  })
})
describe('trying again', () => {
  it('a refused sale waits longer each time and does not hold up the others', () => {
    queueSaleV2('bad', body); queueSaleV2('good', body); let at = 1_000_000; const gaps: number[] = []
    for (let n = 0; n < 4; n++) { writeQueue(settledQueue(readQueue(), [], [{ ref: 'bad', reason: 'x' }])); wasRefused(readQueue(), ['bad'], at); let m = 0; while (!dueNow(readQueue(), at + m * 60_000).some(s => s.ref === 'bad')) m++; gaps.push(m); expect(dueNow(readQueue(), at).map(s => s.ref)).toEqual(['good']); at += m * 60_000 }
    expect(gaps).toEqual([5, 10, 20, 40])
  })
})
