import { describe, it, expect, vi } from 'vitest'

// PARITY-11 P3 — tool search: the brief's three example questions find the right tool first.
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
const { rankTools, CONNECTOR_ASK_TOOLS } = await import('./ask-tools')
const { CONNECTORS } = await import('./catalog')

const all = CONNECTORS.flatMap(c => c.tools.map(t => ({ ...t, mode: 'always' as const, service: c.name })))

describe('rankTools', () => {
  it.each([
    ["what's in my calendar Thursday", ['gcal_list_events', 'outlook_list_events']],
    ['unpaid Xero invoices', ['xero_list_invoices']],
    ['find the supplier email about milk', ['gmail_search', 'outlook_search_mail']],
    ['save this menu to my Drive as a doc', ['gdrive_save_doc']],
    ['open the attachment on the dairy email', ['gmail_get_attachment']],
  ])('%s → %s', (q, firsts) => {
    expect(firsts).toContain(rankTools(all, q)[0].name)
  })
  it('returns at most 5 and nothing for an unrelated question', () => {
    expect(rankTools(all, 'calendar email invoice files drive').length).toBeLessThanOrEqual(5)
    expect(rankTools(all, 'zzz qqq')).toEqual([])
  })
  it('the two deferred tools are small (keeps every connected turn cheap)', () => {
    expect(JSON.stringify(CONNECTOR_ASK_TOOLS).length).toBeLessThan(1800)
  })
})
