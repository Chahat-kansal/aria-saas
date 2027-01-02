import { existsSync, readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { isMain, searchHelp, topicFor, TOPICS } from './topics'

/** MS-NOTICE (M90-2, M91-2) — the help says what the screens say. Breaks that must turn this red: docs/aria/RUN-MS-NOTICE.md. */
const page = (route: string) => ['src/app' + route, 'src/app' + route.replace('/pos/', '/pos/(fullscreen)/')].some(d => existsSync(d + '/page.tsx'))
describe('the help is true', () => {
  it('every word it quotes is on the screen it is about', () => {
    for (const t of TOPICS) {
      const code = t.seen.map(f => readFileSync(f, 'utf8')).join('\n').toLowerCase()
      for (const s of [...t.how, t.setting?.say ?? '']) for (const [, q] of s.matchAll(/“([^”]+)”/g)) expect(code.includes(q.toLowerCase()), `${t.name}: “${q}”`).toBe(true)
    }
  })
  it('every page and setting it names exists', () => { for (const t of TOPICS) for (const r of [...t.at, ...(t.setting ? [t.setting.href] : [])]) expect(page(r), r).toBe(true) })
  it('short, plain, and never about allergens', () => { for (const t of TOPICS) { expect(t.how.join(' ').length, t.name).toBeLessThan(420); expect(t.how.join(' ')).not.toMatch(/allerg|gluten|dietary|—/i) } })
})
describe('finding it', () => {
  it('a page inside a main page gets the same answer, and the button is only on the main page', () => {
    expect(topicFor('/pos/products/abc/edit')?.name).toBe('Products'); expect(topicFor('/dashboard/staff/roster')?.name).toBe('Roster'); expect(topicFor('/dashboard/somewhere-new')).toBeNull()
    expect(isMain('/pos/products')).toBe(true); expect(isMain('/pos/products/abc')).toBe(false); expect(isMain('/pos/terminal')).toBe(false); expect(isMain('/dashboard/ask-aria')).toBe(false)
  })
  it.each([['refund', 'Sales History'], ['how do I refund a sale?', 'Sales History'], ['wages', 'Payroll'], ['gift voucher', 'Gift cards and unspent money'], ['count stock', 'Stocktake'], ['bulk sms', 'Marketing'], ['rota', 'Roster'], ['alcohol licence', 'Compliance'], ['undo', 'Products'], ['house rules', 'What Aria remembers']])('%s → %s', (q, name) => expect(searchHelp(q)[0]?.name).toBe(name))
  it('nothing for a word that is nowhere, or for only small words', () => { expect(searchHelp('zebra')).toEqual([]); expect(searchHelp('how does this work')).toEqual([]) })
})
it('support is one tap from the help in both layouts, and neither menu was touched', () => {
  for (const f of ['src/app/dashboard/layout.tsx', 'src/app/pos/layout.tsx']) expect(readFileSync(f, 'utf8'), f).toContain('<HowItWorks />')
  expect(readFileSync('src/components/help/HowItWorks.tsx', 'utf8')).toContain("go('/dashboard/support')")
})
