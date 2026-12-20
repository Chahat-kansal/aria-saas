// FIX-ROUND-3A Phase 3 — POS home header (phone audit 2, N4): no raw UUID, a dated venue-clock time,
// and never "open the register" while it is open.
process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openedByLabel, openedAtLabel, noSalesYetLine } from './session-header'

const UUID = 'e4b3703a-784c-41b7-a141-46e67a4485d0'

describe('openedByLabel', () => {
  it('the owner is named, never the UUID', () => {
    const l = openedByLabel({ openedBy: UUID, ownerUserId: UUID, ownerName: 'Chris Smith', viewerUserId: UUID })
    expect(l).toBe('Chris')
  })
  it('owner with no name, viewing their own register → "you"', () => {
    expect(openedByLabel({ openedBy: UUID, ownerUserId: UUID, ownerName: null, viewerUserId: UUID })).toBe('you')
  })
  it('someone else → "a team member", never the id', () => {
    const l = openedByLabel({ openedBy: UUID, ownerUserId: 'other', ownerName: 'Chris', viewerUserId: 'viewer' })
    expect(l).toBe('a team member')
    expect(l).not.toContain(UUID)
  })
  it('null → null', () => expect(openedByLabel({ openedBy: null, ownerUserId: UUID, ownerName: 'C', viewerUserId: UUID })).toBeNull())
})

describe('openedAtLabel — venue clock, with a date when not today', () => {
  const now = new Date('2026-12-20T01:13:00Z') // 12:13 pm AEDT Sun 20 Dec
  it('a session opened at 01:44 am AEDT on Sat 19 Dec reads "yesterday at 1:44 am AEDT"', () => {
    expect(openedAtLabel('2026-12-18T14:44:00Z', 'Australia/Melbourne', now)).toBe('yesterday at 1:44 am AEDT')
  })
  it('older sessions carry the date', () => {
    expect(openedAtLabel('2026-12-16T22:10:00Z', 'Australia/Melbourne', now)).toMatch(/^Thu 17 Dec at 9:10 am AEDT$/)
  })
})

describe('noSalesYetLine', () => {
  it('register open → does not tell you to open it', () => {
    expect(noSalesYetLine('My Business', true)).not.toMatch(/Open the register/)
  })
  it('register closed → does', () => {
    expect(noSalesYetLine('My Business', false)).toMatch(/Open the register/)
  })
})

describe('source rail — the POS home header never prints opened_by', () => {
  it('app/pos/page.tsx renders opened_by_name, not session.opened_by', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'app', 'pos', 'page.tsx'), 'utf8')
    expect(src).not.toMatch(/\{session\.opened_by\}/)
    expect(src).toMatch(/by \{openedByName\}/)
  })
})
