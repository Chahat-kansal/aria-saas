import { describe, it, expect, vi } from 'vitest'

// PARITY-11 P2/P3 — provider mappings that carry numbers or dates the owner reads.
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
const { runProviderTool, localMidnight, xeroDate } = await import('./providers')

const cred = (context: Record<string, unknown> = {}) => ({ accessToken: 'tok-1234567890', context })
function respond(body: unknown) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const f = (async (url: string, init?: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status: 200 }) }) as unknown as typeof fetch
  return { f, calls }
}

describe('dates', () => {
  it('local midnight in Melbourne summer is 13:00Z the day before', () => {
    expect(localMidnight('2026-12-25', 'Australia/Melbourne')).toBe('2026-12-24T13:00:00.000Z')
    expect(localMidnight('2026-07-01', 'Australia/Perth')).toBe('2026-06-30T16:00:00.000Z')
  })
  it('reads both Xero date shapes', () => {
    expect(xeroDate('/Date(1766188800000+0000)/')).toBe('2025-12-20')
    expect(xeroDate('2026-12-20T00:00:00')).toBe('2026-12-20')
    expect(xeroDate(null)).toBeNull()
  })
})

describe('Xero invoices', () => {
  it('"unpaid" asks for AUTHORISED sales invoices with the tenant header, and totals what is due from the rows', async () => {
    const { f, calls } = respond({ Invoices: [
      { InvoiceNumber: 'INV-1', Contact: { Name: 'Bean Co' }, Status: 'AUTHORISED', Total: 110, AmountDue: 110, DueDateString: '2026-12-01T00:00:00' },
      { InvoiceNumber: 'INV-2', Contact: { Name: 'Milk Co' }, Status: 'AUTHORISED', Total: 55.5, AmountDue: 20.25, DueDateString: '2099-01-01T00:00:00' },
    ] })
    const r = await runProviderTool({ tool: 'xero_list_invoices', input: { status: 'unpaid' }, cred: cred({ tenant_id: 'T1' }), fetchImpl: f, integrationKey: 'conn_xero' }) as { invoices: unknown[]; total_due: number }
    expect(calls[0].url).toContain('Statuses=AUTHORISED')
    expect(decodeURIComponent(calls[0].url)).toContain('Type=="ACCREC"')
    expect((calls[0].init?.headers as Record<string, string>)['xero-tenant-id']).toBe('T1')
    expect(r.invoices).toHaveLength(2)
    expect(r.total_due).toBe(130.25)
  })
  it('"overdue" keeps only past-due rows still owing', async () => {
    const { f } = respond({ Invoices: [
      { InvoiceNumber: 'INV-1', Status: 'AUTHORISED', Total: 110, AmountDue: 110, DueDateString: '2026-12-01T00:00:00' },
      { InvoiceNumber: 'INV-2', Status: 'AUTHORISED', Total: 55, AmountDue: 55, DueDateString: '2099-01-01T00:00:00' },
    ] })
    const r = await runProviderTool({ tool: 'xero_list_invoices', input: { status: 'overdue' }, cred: cred({ tenant_id: 'T1' }), fetchImpl: f, integrationKey: 'conn_xero' }) as { invoices: Array<{ number: string }>; total_due: number }
    expect(r.invoices.map(i => i.number)).toEqual(['INV-1'])
    expect(r.total_due).toBe(110)
  })
})

describe('Drive save (D8 / E8)', () => {
  it('a "doc" is uploaded as a Google Doc by conversion; a "sheet" from CSV as a Google Sheet', async () => {
    const { f, calls } = respond({ id: 'f1', name: 'Menu', webViewLink: 'https://docs.google.com/x' })
    await runProviderTool({ tool: 'gdrive_save_doc', input: { name: 'Menu', format: 'doc', content: '# Menu\nFlat white $5' }, cred: cred(), fetchImpl: f, integrationKey: 'conn_gdrive' })
    expect(calls[0].url).toContain('uploadType=multipart')
    expect(String(calls[0].init?.body)).toContain('application/vnd.google-apps.document')
    expect(String(calls[0].init?.body)).toContain('Flat white $5')
    await runProviderTool({ tool: 'gdrive_save_doc', input: { name: 'Stock', format: 'sheet', content: 'a,b\n1,2' }, cred: cred(), fetchImpl: f, integrationKey: 'conn_gdrive' })
    expect(String(calls[1].init?.body)).toContain('application/vnd.google-apps.spreadsheet')
    expect(String(calls[1].init?.body)).toContain('text/csv')
  })
  it('a Google Sheet opened into Ask is exported as CSV text', async () => {
    let n = 0
    const f = (async () => { n++; return n === 1 ? new Response(JSON.stringify({ name: 'Par levels', mimeType: 'application/vnd.google-apps.spreadsheet' })) : new Response('item,par\nmilk,20') }) as unknown as typeof fetch
    const r = await runProviderTool({ tool: 'gdrive_get_file', input: { file_id: 'abc' }, cred: cred(), fetchImpl: f, integrationKey: 'conn_gdrive' }) as { text: string; kind: string }
    expect(r.kind).toBe('spreadsheet_text')
    expect(r.text).toContain('milk,20')
  })
})

describe('provider errors never echo the body', () => {
  it('a 401 says reconnect, not the provider text', async () => {
    const f = (async () => new Response('{"error":"invalid token tok-1234567890"}', { status: 401 })) as unknown as typeof fetch
    await expect(runProviderTool({ tool: 'gmail_search', input: { query: 'x' }, cred: cred(), fetchImpl: f, integrationKey: 'conn_gmail' })).rejects.toThrow(/reconnect/)
  })
})
