import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { appendDictation } from './dictation'

describe('PARITY-13 P2 (M7) — dictation appends into a field', () => {
  it('appends with one space, never doubles one, ignores silence', () => {
    expect(appendDictation('', 'Hi team')).toBe('Hi team')
    expect(appendDictation('Hi team.', 'Delivery is late')).toBe('Hi team. Delivery is late')
    expect(appendDictation('Hi team', '  delivery   is late ')).toBe('Hi team delivery is late')
    expect(appendDictation('Hi team ', 'again')).toBe('Hi team again')
    expect(appendDictation('Keep this', '')).toBe('Keep this')
    expect(appendDictation(null, null)).toBe('')
  })
  it('the staff message and announcement bodies carry the mic', () => {
    for (const p of ['src/app/dashboard/staff/messages/page.tsx', 'src/app/dashboard/staff/announcements/page.tsx']) {
      const s = readFileSync(p, 'utf8')
      expect(s, p).toContain("<DictateInto value={form.body} onChange={body => setForm(f => ({ ...f, body }))}")
    }
    expect(readFileSync('src/components/voice/DictateInto.tsx', 'utf8')).toContain('onTranscript={t => onChange(appendDictation(value, t))}')
  })
})
