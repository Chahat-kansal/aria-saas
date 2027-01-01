import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execSync } from 'child_process'
import { readFileSync } from 'fs'

const writes: Array<{ table: string; set: Record<string, unknown>; where: unknown; not: unknown[] }> = []
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (table: string) => ({
  update: (set: Record<string, unknown>) => ({ match: (where: unknown) => ({ not: async (...not: unknown[]) => { writes.push({ table, set, where, not }); return { error: null } } }) }),
}) } }))

import { openTokens, openXero, sealNewToken, sealRenewedToken, TokenKeyMissing } from './token-store'
import { decryptFieldSafe } from '@/lib/encryption'

const KEY = 'ab'.repeat(32)
beforeEach(() => { writes.length = 0; process.env.ARIA_MASTER_ENCRYPTION_KEY = KEY })
afterEach(() => { delete process.env.ARIA_MASTER_ENCRYPTION_KEY })

describe('M80 — sign-in tokens are kept locked', () => {
  it('a new one is locked for its own shop, and opens again', async () => {
    const s = sealNewToken('xero-abc', 'b1')!
    expect(s).not.toContain('xero-abc')
    expect((await openXero({ id: 'b1', xero_access_token: s, xero_refresh_token: null })).xero_access_token).toBe('xero-abc')
    expect(decryptFieldSafe(s, 'b2')).toBeNull()
    expect(writes).toHaveLength(0)
  })

  it('one saved unlocked is read, and saved again locked the time it is used', async () => {
    const r = await openTokens('lightspeed_connections', { business_id: 'b1' }, 'b1', { access_token: 'old-plain' })
    expect(r.access_token).toBe('old-plain')
    expect(writes).toHaveLength(1)
    expect(decryptFieldSafe(writes[0].set.access_token as string, 'b1')).toBe('old-plain')
    expect(writes[0].set.access_token).not.toBe('old-plain')
    // A renewal saved in between is locked already, so this write misses it; and no token is in a filter.
    expect(writes[0].not).toEqual(['access_token', 'like', '%:%:%'])
    expect(JSON.stringify([writes[0].where, writes[0].not])).not.toContain('old-plain')
  })

  it.each([undefined, '', 'not hex', 'ab'])('with no usable key (%s) a new one is refused and an existing one still works', async key => {
    if (key === undefined) delete process.env.ARIA_MASTER_ENCRYPTION_KEY
    else process.env.ARIA_MASTER_ENCRYPTION_KEY = key
    expect(() => sealNewToken('secret-tok', 'b1')).toThrow(TokenKeyMissing)
    try { sealNewToken('secret-tok', 'b1') } catch (e) { expect(String(e)).not.toContain('secret-tok') }
    expect((await openTokens('businesses', { id: 'b1' }, 'b1', { xero_access_token: 'old-plain' })).xero_access_token).toBe('old-plain')
    expect(sealRenewedToken('next', 'b1')).toBe('next')
    expect(writes).toHaveLength(0)
  })

  it('no route or library writes a token column without the lock', () => {
    const files = execSync("grep -rlE 'businesses|lightspeed_connections|shopify_connections|social_connections|aria_influencer_config' src --include=*.ts", { encoding: 'utf8' })
      .split('\n').filter(f => f && !f.endsWith('.test.ts') && !/database\.types|token-store/.test(f))
    const bad: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      const tables = /from\('(businesses|lightspeed_connections|shopify_connections|social_connections|aria_influencer_config)'\)\s*\.(update|upsert|insert)\(/g
      for (const m of src.matchAll(tables)) {
        const body = src.slice(m.index, m.index! + 900).split(/\n\s*\}[^\n]*\)/)[0]
        for (const w of body.matchAll(/\b(\w*(?:access|refresh)_token)(\s*:\s*([^\n]+)|,)/g)) {
          const v = w[3] ?? ''
          if (!/^(seal(New|Renewed)Token\(|null\b|encryptedPageToken\b|encryptFieldSafe\(|credentialToStore\b|token,)/.test(v)) bad.push(`${f}: ${w[0]}`)
        }
      }
    }
    expect(bad).toEqual([])
  })
})
