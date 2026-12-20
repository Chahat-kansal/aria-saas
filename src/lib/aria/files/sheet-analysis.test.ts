import { describe, it, expect } from 'vitest'
import { analyseRows, formatSheetFacts, parseNumber } from './sheet-analysis'
import { parseAttachment, attachmentsToContentBlocks, type ParsedAttachment } from '@/lib/aria/attachments'

describe('PARITY-3 P1 (E3) — spreadsheet maths is done in code', () => {
  it('parses Australian money cells, refuses junk', () => {
    expect(parseNumber('$1,234.50')).toBe(1234.5)
    expect(parseNumber('(12.00)')).toBe(-12)
    expect(parseNumber('-$3')).toBe(-3)
    expect(parseNumber('12%')).toBe(12)
    expect(parseNumber('abc')).toBeNull()
    expect(parseNumber('')).toBeNull()
    expect(parseNumber('1,2')).toBeNull()
  })

  it('sums EVERY row, groups by a text column, never folds junk in as zero', () => {
    const rows = [['Item', 'Category', 'Sales'], ['Latte', 'Coffee', '$4.50'], ['Flat white', 'Coffee', 5], ['Muffin', 'Food', '3.25'], ['Toastie', 'Food', 8]]
    for (let i = 0; i < 2000; i++) rows.push(['Latte', 'Coffee', 4.5])
    const a = analyseRows('Sheet1', rows)
    expect(a.rows).toBe(2004)
    const sales = a.columns.find(c => c.name === 'Sales')!
    expect(sales.sum).toBe(4.5 + 5 + 3.25 + 8 + 2000 * 4.5)
    expect(sales.min).toBe(3.25)
    expect(sales.max).toBe(8)
    const g = a.groups.find(x => x.by === 'Category' && x.of === 'Sales')!
    expect(g.groups).toEqual([{ key: 'Coffee', sum: 9009.5, count: 2002 }, { key: 'Food', sum: 11.25, count: 2 }])
    const facts = formatSheetFacts('sales.csv', [a])
    expect(facts).toMatch(/COMPUTED BY CODE/)
    expect(facts).toMatch(/Sales: numeric, 2004 values — total 9,020.75/)
  })

  it('a mostly-numeric column reports its non-numeric cells instead of counting them as 0', () => {
    const rows: Array<Array<string | number>> = [['Qty']]
    for (let i = 0; i < 19; i++) rows.push([1])
    rows.push(['n/a'])
    const c = analyseRows('S', rows).columns[0]
    expect(c.sum).toBe(19)
    expect(c.nonNumeric).toBe(1)
    expect(c.mean).toBe(1)
  })

  it('an attached CSV carries the computed facts into what the model reads', async () => {
    const csv = 'Item,Sales\nLatte,4.5\nMuffin,3.25\n'
    const parsed = await parseAttachment({ name: 'x.csv', type: 'text/csv', arrayBuffer: async () => new TextEncoder().encode(csv).buffer as ArrayBuffer }) as ParsedAttachment
    expect(parsed.kind).toBe('spreadsheet_text')
    expect(parsed.row_count).toBe(2)
    expect(parsed.extracted_text).toMatch(/COMPUTED BY CODE[\s\S]*Sales: numeric, 2 values — total 7.75/)
  })
})

describe('PARITY-3 P1 (E2) — native PDF document blocks', () => {
  const pdf: ParsedAttachment = { kind: 'pdf_text', filename: 'award.pdf', bytes: 10, page_count: 3, extracted_text: 'TEXT LAYER', native_pdf: true, mediaType: 'application/pdf', base64: 'QUJD' }
  it('a short PDF is sent natively and its text is not paid for twice', () => {
    const blocks = attachmentsToContentBlocks('What does clause 3 say?', [pdf])
    expect(blocks[0]).toEqual({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'QUJD' } })
    const text = blocks[blocks.length - 1].text as string
    expect(text).toMatch(/award\.pdf \(PDF, 3 pages, attached above as a document/)
    expect(text).not.toMatch(/TEXT LAYER/)
  })
  it('a PDF without native bytes keeps the text path exactly as before', () => {
    const blocks = attachmentsToContentBlocks('q', [{ ...pdf, native_pdf: undefined, base64: undefined }])
    expect(blocks.some(b => b.type === 'document')).toBe(false)
    expect(blocks[0].text).toMatch(/TEXT LAYER/)
  })
})
