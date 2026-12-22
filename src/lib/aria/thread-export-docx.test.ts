import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { threadToDocx } from './thread-export-docx'
import { ownerAppPath } from '@/lib/owner-entry'

describe('Word export', () => {
  it('is a real .docx holding the words, the table cells and no markdown marks', async () => {
    const { doc, Packer } = await threadToDocx({ title: 'Sales', exportedAt: new Date(), turns: [
      { role: 'user', text: 'How did we go?' },
      { role: 'aria', text: '## Today\n\n- **Coffee** led\n\n| Item | Sold |\n|---|---|\n| Latte | 41 |' },
    ] })
    const zip = XLSX.CFB.read(await Packer.toBuffer(doc), { type: 'buffer' })
    const xml = Buffer.from(XLSX.CFB.find(zip, '/word/document.xml')!.content as Uint8Array).toString('utf8')
    expect(xml).toContain('How did we go?'); expect(xml).toContain('Latte'); expect(xml).toContain('<w:tbl>')
    expect(xml).not.toContain('**'); expect(xml).not.toContain('|---')
  })
})
describe('/owner?to=', () => {
  it('opens known tabs only', () => {
    expect(ownerAppPath('sip-1', 'jobs')).toBe('/owner/sip-1/jobs')
    expect(ownerAppPath('sip-1', '//evil.com')).toBe('/owner/sip-1')
    expect(ownerAppPath('sip-1')).toBe('/owner/sip-1')
  })
})
