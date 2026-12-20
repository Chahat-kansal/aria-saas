import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import { clockInName, clockInOptions } from './clock-in-picker'

// FIX-ROUND-4B Phase 3 — the clock-in picker must send exactly what the timesheets route matches.
// MUTATION CHECKS (RUN-FIX-ROUND-4B.md):
//  - make clockInName return preferred_name when present → "value is the name the route matches" red
//  - put the free-text "Your name" input back as the only control → "Staff page uses the picker" red

describe('clockInOptions', () => {
  const members = [
    { first_name: 'Priya', last_name: 'Shah', preferred_name: 'Pri', position: 'Sales', status: 'active' },
    { first_name: 'Tom', last_name: 'Ng', preferred_name: null, position: null, status: 'active' },
    { first_name: 'Old', last_name: 'Hand', status: 'terminated' },
    { first_name: 'tom', last_name: 'ng', status: 'active' },
  ]
  it('value is the name the route matches (first + last), never the preferred name', () => {
    const opts = clockInOptions(members)
    expect(opts.map(o => o.value)).toEqual(['Priya Shah', 'Tom Ng'])
    expect(clockInName(members[0])).toBe('Priya Shah')
  })
  it('label shows the preferred name and position', () => {
    expect(clockInOptions(members)[0].label).toBe('Pri (Priya Shah) — Sales')
  })
  it('only active staff, de-duplicated case-insensitively', () => {
    expect(clockInOptions(members)).toHaveLength(2)
  })
  it('matches the route rule byte-for-byte', () => {
    const route = readFileSync(path.join(__dirname, '../../app/api/pos/timesheets/route.ts'), 'utf8')
    expect(route).toContain("`${m.first_name} ${m.last_name}`.trim().toLowerCase() === staff_name.trim().toLowerCase()")
    expect(route).toContain(".eq('status', 'active')")
  })
})

describe('Staff page', () => {
  const page = readFileSync(path.join(__dirname, '../../app/dashboard/staff/page.tsx'), 'utf8')
  it('uses the picker and still posts staff_name only', () => {
    expect(page).toContain('clockInOptions(')
    const sel = page.indexOf('<select value={options.some(')
    expect(sel).toBeGreaterThan(-1)
    expect(page.slice(sel, sel + 300)).toContain('aria-label="Who is clocking in"')
    expect(page).toContain("body: JSON.stringify({ staff_name: name.trim() })")
  })
  it('shows Australian dates in the week headers', () => {
    expect(page).toContain('{formatAuDate(weekDates[0])} – {formatAuDate(weekDates[6])}')
    expect(page).toContain('Week of {formatAuDate(week)}')
  })
})
