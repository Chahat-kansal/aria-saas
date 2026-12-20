import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { activeAutomationCount } from './automation-count'

// FIX-ROUND-4A P6 — "Active automations 2" (Marketing, hard-coded) vs "Automations (0 active)" (Winback).
describe('activeAutomationCount — one count for both pages', () => {
  it('counts only is_active === true', () => {
    expect(activeAutomationCount([{ is_active: false }, { is_active: true }, { is_active: null }, {}])).toBe(1)
    expect(activeAutomationCount([])).toBe(0)
  })
  it('an unread list is unknown (null), never 0', () => {
    expect(activeAutomationCount(undefined)).toBeNull()
    expect(activeAutomationCount(null)).toBeNull()
  })
  it('Marketing no longer hard-codes the figure; both pages use the helper', () => {
    const m = readFileSync('src/app/dashboard/marketing/page.tsx', 'utf8')
    expect(m).not.toMatch(/label: 'Active automations', value: '\d+'/)
    expect(m).toContain('activeAutomationCount(d.automations)')
    expect(readFileSync('src/app/dashboard/winback/page.tsx', 'utf8')).toContain('activeAutomationCount(automations)')
  })
  it('the automations route no longer serves defaults when its read fails', () => {
    expect(readFileSync('src/app/api/aria/winback-automations/route.ts', 'utf8')).toMatch(/if \(readErr\)/)
  })
})
