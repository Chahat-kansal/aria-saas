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
    // TEAM-5 — both are written on Messages now, in one box.
    expect(readFileSync('src/app/dashboard/staff/messages/page.tsx', 'utf8')).toContain('<DictateInto value={body} onChange={b => { setBody(b)')
    expect(readFileSync('src/components/voice/DictateInto.tsx', 'utf8')).toContain('onTranscript={t => onChange(appendDictation(value, t))}')
  })
})
