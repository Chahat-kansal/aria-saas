/** MS-BRAND (M55) — "Ask Aria about this" on every record. MUTATION CHECKS: docs/aria/RUN-MS-BRAND.md. */
import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { buildAskRequest } from '@/lib/aria/attach-accept'
import { askAboutHref, askAboutLineHref, readAbout, turnRecords } from './about-link'
import { pageRecord } from './page-context'
import { parseMentions } from '@/lib/aria/mentions'

const ID = '11111111-1111-4111-8111-111111111111', search = (href: string) => href.slice(href.indexOf('?'))
describe('from the record to the question', () => {
  it('names the record in the box, and the server resolves the same one', () => {
    for (const type of ['product', 'staff', 'supplier', 'customer', 'crm_customer', 'sale'] as const) {
      const a = readAbout(search(askAboutHref(type, ID, 'Flat white & co')))!
      expect(a.pick).toEqual({ type, id: ID, label: 'Flat white & co' }); expect(a.text).toBe('Tell me about @Flat white & co ')
      const sent = turnRecords([a.pick!])
      if (type === 'sale' || type === 'crm_customer') { expect(sent.mentions).toBeUndefined(); expect(pageRecord(sent.page_context)).toMatchObject({ type, id: ID }) }
      else { expect(sent.page_context).toBeUndefined(); expect(parseMentions(sent.mentions)).toEqual([{ type, id: ID }]) }
    }
  })
  it('a report line is only words', () => {
    const a = readAbout(search(askAboutLineHref('sales report, 2026-12-01 to 2026-12-26', 'FLAT WHITE')))!
    expect(a).toEqual({ pick: null, text: 'Tell me about “FLAT WHITE” in my sales report, 2026-12-01 to 2026-12-26. ' })
  })
  it('anything odd is ignored', () => { for (const s of ['', '?about=product:1', '?about=businesses:' + ID, '?about=report']) expect(readAbout(s)).toBeNull() })
  it('a file with the question does not lose the record', () => {
    const { body } = buildAskRequest({ message: 'x', ...turnRecords([{ type: 'product', id: ID }, { type: 'sale', id: ID }]) }, [new Blob(['a']) as Blob & { name?: string }])
    expect(JSON.parse(String((body as FormData).get('mentions')))).toEqual([{ type: 'product', id: ID }])
    expect(JSON.parse(String((body as FormData).get('page_context')))).toEqual({ record: { type: 'sale', id: ID } })
    expect(readFileSync('src/app/api/aria/ask/route.ts', 'utf8')).toContain("extras.page = JSON.parse(String(formData.get('page_context')))")
  })
  it('opening it sends nothing', () => {
    const page = readFileSync('src/components/ask-aria-ax/AskAriaTransition.tsx', 'utf8'), at = page.indexOf('const about = readAbout(')
    expect(page.slice(at, page.indexOf('}, [])', at))).not.toMatch(/\bask\(|\bsend\(|fetch\(/)
  })
})
