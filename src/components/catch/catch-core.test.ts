import { describe, it, expect } from 'vitest'
import { acceptMatches, acceptsImages, acceptsText, csvHeaders, csvRowCount, describeAccept, dragCandidates, isEditable, looksTabular, pickTargets, plainError, readCatch, supplierFromName } from './catch-core'

const f = (name: string, type = '') => ({ name, type })

describe('CATCH-1 acceptMatches — the browser accept grammar', () => {
  it('extensions, wildcards, exact MIME, empty = anything', () => {
    expect(acceptMatches('.csv,text/csv', f('a.CSV'))).toBe(true)
    expect(acceptMatches('image/*', f('x.png', 'image/png'))).toBe(true)
    expect(acceptMatches('image/*', f('x.pdf', 'application/pdf'))).toBe(false)
    expect(acceptMatches('image/jpeg,image/png', f('x.webp', 'image/webp'))).toBe(false)
    expect(acceptMatches('', f('anything.bin'))).toBe(true)
    expect(acceptMatches(undefined, f('anything.bin'))).toBe(true)
  })
  it('knows when a camera / text paste fits', () => {
    expect(acceptsImages('.csv')).toBe(false)
    expect(acceptsImages('image/*,.pdf')).toBe(true)
    expect(acceptsText('.csv,text/csv')).toBe('csv')
    expect(acceptsText('.csv,.txt')).toBe('csv')
    expect(acceptsText('image/*')).toBeNull()
    expect(describeAccept('image/*,.pdf')).toBe('photos or PDFs')
  })
})

describe('CATCH-1 readCatch — the instant read and ONE next step', () => {
  it('invoice by name → log it, with the supplier only when the name carries one', () => {
    const r = readCatch(f('Invoice-Bidfood-0412.pdf', 'application/pdf'), null, '/dashboard')
    expect(r.kind).toBe('invoice')
    expect(r.title).toBe('Looks like a supplier invoice from Bidfood')
    expect(r.next?.action).toEqual({ kind: 'go', path: '/dashboard/receipt-scan', handoff: true })
    expect(readCatch(f('invoice_0412.pdf', 'application/pdf')).title).toBe('Looks like a supplier invoice')
  })
  it('no next step that points at the page you are already on', () => {
    expect(readCatch(f('invoice.pdf', 'application/pdf'), null, '/dashboard/receipt-scan').next).toBeUndefined()
  })
  it('docket photo → propose a stock receipt through Ask (the PARITY-3+13 photo proposal)', () => {
    const r = readCatch(f('docket.jpg', 'image/jpeg'))
    expect(r.kind).toBe('docket')
    expect(r.next?.action.kind).toBe('ask')
    // The draft must trigger the existing delivery reader's regex.
    expect((r.next!.action as { draft: string }).draft).toMatch(/stock receipt|docket/)
  })
  it('CSV headers decide: customers, stock, prices, else analyse', () => {
    expect(readCatch(f('x.csv', 'text/csv'), 'First Name,Email,Phone\na,b,c').kind).toBe('customer-sheet')
    expect(readCatch(f('x.csv', 'text/csv'), 'SKU,Name,Qty\n1,a,2\n2,b,3').kind).toBe('stock-sheet')
    expect(readCatch(f('x.csv', 'text/csv'), 'SKU,Name,Qty\n1,a,2\n2,b,3').detail).toBe('2 rows · columns: sku, name, qty')
    expect(readCatch(f('x.csv', 'text/csv'), 'Product,Cost\nmilk,2').kind).toBe('price-sheet')
    expect(readCatch(f('x.csv', 'text/csv'), 'Date,Amount\n1,2').kind).toBe('sheet')
    expect(readCatch(f('x.csv', 'text/csv'), 'Date,Amount\n1,2', '/dashboard/ask-aria').next).toBeUndefined()
  })
  it('a plain photo gets no invented story', () => {
    expect(readCatch(f('IMG_2231.jpg', 'image/jpeg'))).toEqual({ kind: 'photo', title: 'A photo' })
  })
  it('supplierFromName never returns a generic word', () => {
    expect(supplierFromName('tax-invoice-final.pdf')).toBeNull()
    expect(supplierFromName('PFD_invoice.pdf')).toBe('PFD')
  })
})

describe('CATCH-1 routing + words', () => {
  const T = (id: string, accept: string, extra: Partial<{ primary: boolean; visible: boolean; disabled: boolean; order: number }> = {}) =>
    ({ id, accept, visible: true, disabled: false, order: 1, ...extra })
  it('pickTargets: visible + enabled + accept-matching, primary first, then newest', () => {
    const ts = [T('a', 'image/*', { order: 1 }), T('b', 'image/*', { order: 3 }), T('c', '.csv'), T('d', 'image/*', { visible: false }), T('e', 'image/*', { disabled: true })]
    expect(pickTargets(ts, [f('p.png', 'image/png')]).map(t => t.id)).toEqual(['b', 'a'])
    expect(pickTargets([...ts, T('p', 'image/*', { primary: true })], [f('p.png', 'image/png')])[0].id).toBe('p')
    expect(pickTargets(ts, [f('x.exe', 'application/x-msdownload')])).toEqual([])
    expect(dragCandidates(ts, []).map(t => t.id)).toEqual(['a', 'b', 'c'])
  })
  it('plainError never shows a raw status alone', () => {
    expect(plainError(new Error('413 Payload Too Large'))).toMatch(/too big/)
    expect(plainError('Failed to fetch')).toMatch(/connection dropped/)
    expect(plainError('')).toMatch(/Try again/)
  })
  it('csv helpers + tabular paste detection', () => {
    expect(csvHeaders('\uFEFF"Name";"Qty"\n')).toEqual(['name', 'qty'])
    expect(csvRowCount('a,b\n1,2\n\n3,4')).toBe(2)
    expect(looksTabular('a,b\n1,2')).toBe(true)
    expect(looksTabular('just words')).toBe(false)
    expect(isEditable(null)).toBe(false)
  })
})
