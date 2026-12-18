import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { toIntegration } from './integration-row'

// LIVE-REPAIR-5 B15 — the route returns pos_oauth_integrations rows keyed by integration_key; the
// page matched `supplier_key`. MUTATION CHECK: revert the page's load to
// `setIntegrations(d.integrations ?? [])` → test 2 red; map supplier_key from nothing → test 1 red.

describe('supplier integrations page reads the route’s real row shape', () => {
  it('maps a pos_oauth_integrations row to the page shape', () => {
    const row = { id: 'i1', integration_key: 'bidfood', status: 'connected', external_account_id: 'A123', external_account_name: 'Jo', config: { contact_email: 'jo@x.co', contact_phone: '04', notes: 'n' } }
    expect(toIntegration(row)).toEqual({ id: 'i1', supplier_key: 'bidfood', account_number: 'A123', contact_email: 'jo@x.co', contact_name: 'Jo', contact_phone: '04', notes: 'n', status: 'connected' })
  })
  it('the page maps rows on load and on save', () => {
    const src = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
    expect(src).toContain('.map(toIntegration)')
    expect(src).toContain('toIntegration(d.integration)')
  })
})
