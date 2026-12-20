import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { readConnectResult } from './connect-result'

describe('readConnectResult', () => {
  it('a setup-needed redirect is never a success', () => {
    expect(readConnectResult('shopfront_setup_needed')).toEqual({ kind: 'setup_needed', label: 'Shopfront' })
  })
  it('a plain provider name is a success', () => {
    expect(readConnectResult('square')).toEqual({ kind: 'success', label: 'Square' })
  })
  it('junk is unknown, not success', () => {
    expect(readConnectResult('x y <b>')).toEqual({ kind: 'unknown' })
    expect(readConnectResult(null)).toEqual({ kind: 'none' })
  })
  it('/pos/import renders through readConnectResult (no raw "connected successfully" on any value)', () => {
    const src = readFileSync('src/app/pos/import/page.tsx', 'utf8')
    expect(src).toContain('readConnectResult(urlSuccess)')
    expect(src).not.toMatch(/urlSuccess\.charAt\(0\)/)
  })
})
