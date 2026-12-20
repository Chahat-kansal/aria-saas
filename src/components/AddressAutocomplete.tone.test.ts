import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-3B Phase 5 — Settings › Customer hub links showed a WHITE address box (light-only input,
// dark text) on the dark dashboard, and "Enter manually" at 35% black was near-invisible (phone audit
// row 60). Source-level (this repo's vitest cannot import .tsx — tsconfig `jsx: preserve`), so it
// checks the wiring, not pixels.
//
// MUTATION CHECKS: drop `tone="dark"` from settings/business/page.tsx → "Settings passes the dark tone"
// red; set the default to `tone = 'dark'` → "onboarding keeps the light default" red.

const comp = readFileSync(path.join(__dirname, 'AddressAutocomplete.tsx'), 'utf8')
const settings = readFileSync(path.join(__dirname, '../app/dashboard/settings/business/page.tsx'), 'utf8')
const onboarding = readFileSync(path.join(__dirname, '../app/onboarding/page.tsx'), 'utf8')

describe('AddressAutocomplete tone', () => {
  it('Settings passes the dark tone', () => {
    expect(settings).toMatch(/<AddressAutocomplete\s+tone="dark"/)
  })

  it('onboarding keeps the light default', () => {
    expect(comp).toMatch(/tone = 'light',/)
    const block = onboarding.slice(onboarding.indexOf('<AddressAutocomplete'), onboarding.indexOf('/>', onboarding.indexOf('<AddressAutocomplete')))
    expect(block).not.toContain('tone=')
  })

  it('the dark branch never draws dark text on a white box, and the manual-entry link is sage', () => {
    const darkInput = comp.match(/className=\{dark\s*\?\s*'([^']+)'/)?.[1] ?? ''
    expect(darkInput).not.toContain('text-[#1a1a16]')
    expect(darkInput).toContain('text-[var(--text-primary')
    const links = [...comp.matchAll(/onClick=\{onManualEntry\} className=\{dark \? '([^']+)'/g)].map(m => m[1])
    expect(links).toHaveLength(2)
    for (const l of links) expect(l).toContain('text-[#7FB897]')
  })
})
