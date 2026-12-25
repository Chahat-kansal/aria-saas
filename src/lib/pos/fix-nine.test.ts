import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
vi.mock('@/lib/aria/customer-pii', () => ({ encryptCustomerPII: (s: Record<string, unknown>) => Object.fromEntries(Object.keys(s).map(k => [k + '_enc', 'x'])) }))
import { posCustomerUpdate } from '@/lib/pos/customer-update'
import { promoScope } from '@/lib/pos/promo-fields'
import { bornOn } from '@/lib/loyalty/birthday-today'
import { matches } from '@/lib/ui/pick-matches'

// FIX-NINE-1 (26 Dec 2026) — faults found by pressing every button on the dashboard.
const LIVE_SCOPES = ['all', 'category', 'product'] // pos_promotions_applies_to_check, read from production 26 Dec 2026

describe('customer page saves', () => {
  it('turning marketing off stops texts and emails, not only the old combined flag', () => {
    expect(posCustomerUpdate({ marketing_consent: false }, 'b')).toMatchObject({ marketing_consent: false, sms_consent: false, email_consent: false, consent_source: 'staff_update' })
  })
  it('writes tags and notes, refreshes the encrypted copy, and leaves consent alone', () => {
    const u = posCustomerUpdate({ tags: ['vip'], notes: 'hi' }, 'b')!
    expect(u).toMatchObject({ tags: ['vip'], notes: 'hi', notes_enc: 'x' }); expect('sms_consent' in u).toBe(false)
  })
  it('never writes a key it does not know, and says when there is nothing to save', () => {
    expect(posCustomerUpdate({ points_balance: 999, business_id: 'other' }, 'b')).toBeNull()
  })
})

describe('promotion scope', () => {
  it('every form word becomes one the database takes', () => {
    for (const w of ['order', 'all', 'category', 'item', 'product', 'customer_group'])
      expect(LIVE_SCOPES).toContain(promoScope({ applies_to: w, category_id: 'c', product_id: 'p', customer_group_id: 'g' }).applies_to)
  })
  it('refuses a category, item or group promotion with none chosen: the till would discount the whole order', () => {
    for (const w of ['category', 'item', 'product', 'customer_group']) expect(promoScope({ applies_to: w }).error).toBeTruthy()
  })
  it('leaves callers that never send it as they were', () => { expect(promoScope({ name: 'x' })).toEqual({}) })
})

describe('birthdays', () => {
  const p = [{ birthday: '1990-12-26' }, { birthday: '2000-02-29' }, { birthday: null }, { birthday: '1990-06-12' }]
  it('finds the day, not the month and year', () => { expect(bornOn(p, '12-26')).toEqual([p[0]]) })
  it('29 February counts on the 28th unless it is a leap year', () => { expect(bornOn(p, '02-28', 2027)).toEqual([p[1]]); expect(bornOn(p, '02-28', 2028)).toEqual([]) })
  it('no route filters the date column with LIKE', () => {
    for (const f of ['src/app/api/cron/marketing-automations/route.ts', 'src/app/api/loyalty/birthday-check/route.ts'])
      expect(readFileSync(f, 'utf8')).not.toMatch(/\.like\('birthday'|'birthday', 'like'/)
  })
})

it('choosing by name puts names that start with the words first', () => {
  expect(matches([{ id: '1', name: 'Iced Latte' }, { id: '2', name: 'Latte' }, { id: '3', name: 'Tea' }], 'lat').map(x => x.id)).toEqual(['2', '1'])
})
it('suggestion ids are not wrapped in quotes', () => {
  expect(readFileSync('src/app/api/aria/pos-suggestions/route.ts', 'utf8')).not.toContain("`'${id}'`")
})
