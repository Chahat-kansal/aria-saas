// @vitest-environment jsdom
/** M95 — what the till says out loud, and when it says nothing. */
import { beforeEach, expect, it, vi } from 'vitest'
import { announce, announceWords, heardPolicies, readAnnounce, sayBigDiscount, staffDiscount } from './announce'
const said: string[] = []
beforeEach(() => { said.length = 0; vi.stubGlobal('SpeechSynthesisUtterance', class { lang = ''; constructor(public text: string) {} }); Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: (u: { text: string }) => said.push(u.text) } }) })
const line = (unitPrice: number, qty = 1, discount_percent = 0) => ({ unitPrice, qty, discount_percent })
it('silent until the owner turns it on', () => { for (const p of [undefined, {}, { announce: { on: 'yes' } }]) { heardPolicies(p); announce({ kind: 'void' }); sayBigDiscount([line(10)], 9) } expect(said).toEqual([]) })
it('says each of them, and names nobody', () => {
  heardPolicies({ announce: { on: true, percent: 20 } }); announce({ kind: 'void' }); announce({ kind: 'drawer' }); announce({ kind: 'refund', amount: 12.5 }); announce({ kind: 'refund', amount: 1 })
  expect(said).toEqual(['Sale voided.', 'Drawer opened. No sale.', 'Refund. 12 dollars 50.', 'Refund. 1 dollar.'])
})
it('big is the owner’s number, and counts only what staff took off', () => {
  heardPolicies({ announce: { on: true, percent: 25 } }); sayBigDiscount([line(10), line(10)], 4.9); expect(said).toEqual([]); sayBigDiscount([line(10), line(10)], 5); sayBigDiscount([line(10, 2, 50)], 0); expect(said).toEqual(['Discount of 25 percent.', 'Discount of 50 percent.'])
  expect(staffDiscount([], 5)).toBe(0); expect(readAnnounce({ announce: { on: true, percent: 400 } }).percent).toBe(20)
})
it('a device with no voice is silent and nothing breaks', () => { Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: undefined }); heardPolicies({ announce: { on: true } }); expect(() => announce({ kind: 'void' })).not.toThrow(); expect(announceWords({ kind: 'void' })).toBe('Sale voided.') })
