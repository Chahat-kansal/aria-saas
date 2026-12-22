import { describe, expect, it } from 'vitest'
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx'
import { parseAttachment } from '@/lib/aria/attachments'
import { isAttachable } from '@/lib/aria/attach-accept'
import { wordXmlToText } from './docx-text'

const cell = (t: string) => new TableCell({ children: [new Paragraph(t)] })
describe('GAPS-1 (E1) — Word files', () => {
  it('reads a real .docx: headings, paragraphs, bullets and a table row on one line', async () => {
    const buf = await Packer.toBuffer(new Document({ sections: [{ children: [
      new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Supply agreement')] }),
      new Paragraph({ children: [new TextRun('Fish & chips '), new TextRun({ text: 'daily', bold: true })] }),
      new Paragraph({ text: 'Before 7am', bullet: { level: 0 } }),
      new Table({ rows: [new TableRow({ children: [cell('Flake'), cell('$18.50')] })] }),
    ] }] }))
    const file = { name: 'Agreement.docx', type: '', arrayBuffer: async () => new Uint8Array(buf).buffer as ArrayBuffer }
    expect(isAttachable(file)).toBe(true)
    const p = await parseAttachment(file)
    expect(p).toMatchObject({ kind: 'plain_text' })
    expect((p as { extracted_text: string }).extracted_text).toBe('# Supply agreement\nFish & chips daily\n- Before 7am\n| Flake | $18.50 |')
  })
  it('a file that is not Word, and the old format, say what to do', async () => {
    const bad = (name: string) => parseAttachment({ name, type: '', arrayBuffer: async () => new TextEncoder().encode('nope').buffer as ArrayBuffer })
    expect(await bad('x.docx')).toHaveProperty('error'); expect(await bad('x.doc')).toMatchObject({ error: expect.stringContaining('old Word format') })
  })
  it('leaves out text deleted with tracked changes', () => {
    expect(wordXmlToText('<w:p><w:r><w:t>Keep</w:t></w:r><w:del><w:r><w:t>gone</w:t></w:r></w:del></w:p>')).toBe('Keep')
  })
})
