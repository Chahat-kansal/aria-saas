import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-3B Phase 6 — phone audit row 66 (mm/dd/yyyy pickers on Finance and the audit log).
// Source-level wiring (vitest here cannot import .tsx). The formatting itself is unit-tested in
// src/lib/date-au.format.test.ts.
//
// MUTATION CHECKS: put back `<input type="date" value={from}` on Finance → "Finance" red;
// make AuDateInput render `{value || placeholder}` instead of the formatted date → "shows the AU date" red.

const read = (p: string) => readFileSync(path.join(__dirname, '../../', p), 'utf8')
const comp = read('components/ui/AuDateInput.tsx')

describe('AuDateInput', () => {
  it('shows the AU-formatted date, keeps a real native date input carrying the ISO value', () => {
    expect(comp).toMatch(/const shown = formatAuDate\(value\)/)
    expect(comp).toMatch(/\{shown \|\| placeholder\}/)
    expect(comp).toMatch(/type="date"\s+value=\{value\}/)
    expect(comp).toMatch(/opacity: 0/)
  })

  it.each([
    ['Finance', 'app/dashboard/finance/page.tsx', 2],
    ['Audit log', 'app/dashboard/settings/audit-log/page.tsx', 1],
  ])('%s uses it instead of a raw date input', (_n, file, count) => {
    const src = read(file)
    expect(src).not.toMatch(/<input\s+type="date"|<input type="date"/)
    expect((src.match(/<AuDateInput\b/g) ?? []).length).toBe(count)
  })

  it('the app declares Australian English', () => {
    expect(read('app/layout.tsx')).toContain('<html lang="en-AU"')
  })
})
