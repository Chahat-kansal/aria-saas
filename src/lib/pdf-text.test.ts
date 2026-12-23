import { describe, it, expect, vi } from 'vitest'
// As on Vercel: no canvas package.
vi.mock('@napi-rs/canvas', () => { throw new Error("Cannot find module '@napi-rs/canvas'") })
import { pdfText } from './pdf-text'

/** A small real PDF, written by hand. */
const make = (...pages: string[]) => {
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  pages.forEach((t, i) => { const c = `BT /F1 14 Tf 20 100 Td (${t}) Tj ET`; objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents ${5 + i * 2} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`, `<</Length ${c.length}>>\nstream\n${c}\nendstream`) })
  let b = '%PDF-1.4\n'; const at: number[] = []
  objs.forEach((o, i) => { at.push(b.length); b += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const x = b.length
  return Buffer.from(b + `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`)
}
describe('pdfText', () => {
  it('reads each page and the page count', async () => {
    const r = await pdfText(make('Gift voucher $50', 'Valid to June'))
    expect(r.total).toBe(2)
    expect(r.pages[0]).toContain('Gift voucher $50')
    expect(r.pages[1]).toContain('Valid to June')
  })
  it('stops at the page limit but still says how many there are', async () => {
    const r = await pdfText(make('one', 'two', 'three'), { maxPages: 1 })
    expect(r.pages).toHaveLength(1)
    expect(r.total).toBe(3)
  })
  it('an attached PDF is read, not refused', async () => {
    const { parseAttachment } = await import('./aria/attachments')
    const r = await parseAttachment(new File([new Uint8Array(make('Invoice total $412.50'))], 'inv.pdf', { type: 'application/pdf' }))
    expect(r).not.toHaveProperty('error')
    expect(JSON.stringify(r)).toContain('Invoice total $412.50')
  })
  it('a PDF Aria made can be read back', async () => {
    const { readableText } = await import('./artifacts/workshop/files')
    expect(await readableText('voucher.pdf', make('Gift voucher'))).toContain('Gift voucher')
  })
})
