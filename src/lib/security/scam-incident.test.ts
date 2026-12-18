import { describe, it, expect } from 'vitest'
import { groupIncidents, INCIDENT_STEPS, stepsForType, validateStepRecord } from './scam-incident'

const ID = '0b6f4c1e-1111-4222-8333-444455556666'

describe('stepsForType', () => {
  it('bank is always first, for every scam type', () => {
    for (const t of [null, 'invoice_bank_change', 'identity_documents', 'investment_crypto'] as const) {
      expect(stepsForType(t)[0].id).toBe('bank')
      expect(stepsForType(t)).toHaveLength(INCIDENT_STEPS.length)
    }
  })
  it('a type pulls its own steps ahead of the rest', () => {
    const ids = stepsForType('identity_documents').map(s => s.id)
    expect(ids.indexOf('credit_ban')).toBeLessThan(ids.indexOf('warn_people'))
  })
  it('names IDCARE and both government report sites', () => {
    const all = JSON.stringify(INCIDENT_STEPS)
    expect(all).toContain('1800 595 160')
    expect(all).toContain('https://www.scamwatch.gov.au/report-a-scam')
    expect(all).toContain('https://www.cyber.gov.au/report-and-recover/report')
  })
})

describe('validateStepRecord', () => {
  it('accepts a known step with a clean reference', () => {
    const r = validateStepRecord({ incidentId: ID, stepId: 'bank', scamType: 'invoice_bank_change', reference: 'REF-123/45' })
    expect(r).toEqual({ ok: true, value: { incidentId: ID, stepId: 'bank', scamType: 'invoice_bank_change', reference: 'REF-123/45' } })
  })
  it('rejects bad ids, unknown steps, free text and references on steps that take none', () => {
    expect(validateStepRecord({ incidentId: 'x', stepId: 'bank', scamType: null, reference: null }).ok).toBe(false)
    expect(validateStepRecord({ incidentId: ID, stepId: 'drop table', scamType: null, reference: null }).ok).toBe(false)
    expect(validateStepRecord({ incidentId: ID, stepId: 'bank', scamType: null, reference: 'my card is 4111 1111 1111 1111 and pin 1234 ok' }).ok).toBe(false)
    expect(validateStepRecord({ incidentId: ID, stepId: 'evidence', scamType: null, reference: 'ABC' }).ok).toBe(false)
  })
  it('unknown scam type becomes other', () => {
    const r = validateStepRecord({ incidentId: ID, stepId: 'scamwatch', scamType: 'nope', reference: '' })
    expect(r.ok && r.value.scamType).toBe('other')
  })
})

describe('groupIncidents', () => {
  it('groups by incident, keeps the FIRST time a step was done, newest incident first', () => {
    const rows = [
      { resource_id: ID, created_at: '2026-12-19T01:00:00Z', metadata: { step_id: 'bank', scam_type: 'investment_crypto', reference: null } },
      { resource_id: ID, created_at: '2026-12-19T01:05:00Z', metadata: { step_id: 'bank', scam_type: 'investment_crypto', reference: 'R1' } },
      { resource_id: ID, created_at: '2026-12-19T01:10:00Z', metadata: { step_id: 'scamwatch' } },
      { resource_id: 'b', created_at: '2026-12-20T01:00:00Z', metadata: { step_id: 'bank', scam_type: 'other' } },
      { resource_id: null, created_at: '2026-12-20T02:00:00Z', metadata: { step_id: 'bank' } },
    ]
    const g = groupIncidents(rows)
    expect(g.map(i => i.incident_id)).toEqual(['b', ID])
    const a = g[1]
    expect(a.scam_type).toBe('investment_crypto')
    expect(a.steps).toEqual([
      { step_id: 'bank', done_at: '2026-12-19T01:00:00Z', reference: 'R1' },
      { step_id: 'scamwatch', done_at: '2026-12-19T01:10:00Z', reference: null },
    ])
  })
})
