import { describe, it, expect } from 'vitest'
import { ATTACH_ACCEPT, isAttachable, mergeAttachments, attachmentIcon, userTextWithAttachments, buildAskRequest } from './attach-accept'

const f = (name: string, type: string) => ({ name, type })

describe('ASK-PARITY-1 P3 — chat attachments', () => {
  it('accepts what the server can parse, by type or extension', () => {
    expect(isAttachable(f('menu.pdf', 'application/pdf'))).toBe(true)
    expect(isAttachable(f('stock.xlsx', ''))).toBe(true)
    expect(isAttachable(f('photo.png', 'image/png'))).toBe(true)
    expect(isAttachable(f('notes.md', ''))).toBe(true)
    expect(isAttachable(f('virus.exe', 'application/x-msdownload'))).toBe(false)
    // FILES-1 (23 Dec 2026) — was false: only types with a parser could be attached. Any other type now opens in the
    // workshop, so it attaches; a program still does not.
    for (const n of ['clip.mp4', 'plan.dwg', 'old.doc', 'book.numbers', 'export.myo', 'odd.xyz']) expect(isAttachable(f(n, ''))).toBe(true)
    expect(mergeAttachments([], [{ ...f('huge.dwg', ''), size: 9_000_000 }]).rejected[0]).toMatch(/over 4 MB/)
    expect(ATTACH_ACCEPT).toContain('application/pdf')
  })

  it('caps at five and says why a file did not attach', () => {
    const six = Array.from({ length: 6 }, (_, i) => f('s' + i + '.csv', 'text/csv'))
    const r = mergeAttachments([], [...six, f('x.exe', '')])
    expect(r.files).toHaveLength(5)
    expect(r.rejected).toEqual(['s5.csv (5 files at most)', 'x.exe (that file type can’t be read)'])
  })

  it('labels chips and the user bubble the way classic did', () => {
    expect(attachmentIcon(f('a.png', 'image/png'))).toBe('🖼')
    expect(attachmentIcon(f('a.pdf', 'application/pdf'))).toBe('📄')
    expect(attachmentIcon(f('a.xlsx', ''))).toBe('📊')
    expect(userTextWithAttachments('What is this?', ['a.pdf', 'b.csv'])).toBe('What is this?\n\n📎 a.pdf, b.csv')
    expect(userTextWithAttachments('', ['a.pdf'])).toBe('📎 a.pdf')
  })

  it('sends JSON without files, multipart with them', async () => {
    const j = buildAskRequest({ message: 'hi', conversation_id: 'c1' })
    expect(j.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(j.body as string)).toEqual({ message: 'hi', conversation_id: 'c1' })

    const file = new File(['a,b\n1,2'], 'sales.csv', { type: 'text/csv' })
    const m = buildAskRequest({ message: '', conversation_id: 'c1' }, [file])
    expect(m.headers['Content-Type']).toBeUndefined()
    const fd = m.body as FormData
    expect(fd.get('message')).toBe('Please analyse the attached file(s).')
    expect(fd.get('conversation_id')).toBe('c1')
    expect((fd.getAll('files')[0] as File).name).toBe('sales.csv')
  })
})
