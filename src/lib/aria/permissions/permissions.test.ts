import { describe, it, expect, vi, beforeEach } from 'vitest'

/** PARITY-10 P4 — per-tool Read / Ask / Never, the send/money ceiling, defaults = today, staff role gates. */
const state: { rows: Array<Record<string, unknown>>; missingTable: boolean; owner: string | null; posRole: string | null; customRoles: Array<Record<string, unknown>>; writes: Array<Record<string, unknown>> } =
  { rows: [], missingTable: false, owner: null, posRole: null, customRoles: [], writes: [] }

vi.mock('@/lib/supabase-admin', () => {
  function query(table: string) {
    const eqs: Array<[string, unknown]> = []
    const result = () => {
      if (table === 'aria_tool_permissions') {
        if (state.missingTable) return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.aria_tool_permissions'" } }
        return { data: state.rows.filter(r => eqs.every(([c, v]) => r[c] === v)), error: null }
      }
      if (table === 'businesses') return { data: state.owner && eqs.some(([c, v]) => c === 'user_id' && v === state.owner) ? [{ id: 'b1' }] : [], error: null }
      if (table === 'pos_users') return { data: state.posRole ? [{ role: state.posRole }] : [], error: null }
      if (table === 'pos_custom_roles') return { data: state.customRoles, error: null }
      return { data: [], error: null }
    }
    const q: Record<string, unknown> = {
      select: () => q, limit: () => q, or: () => q,
      eq: (c: string, v: unknown) => { eqs.push([c, v]); return q },
      maybeSingle: async () => { const r = result(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : null, error: r.error } },
      then: (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res),
      upsert: async (row: Record<string, unknown>) => { if (state.missingTable) return { error: { code: '42P01', message: 'relation "public.aria_tool_permissions" does not exist' } }; state.writes.push(row); return { error: null } },
    }
    return q
  }
  return { supabaseAdmin: { from: (t: string) => query(t) } }
})

const P = await import('./index')
const { ARIA_POS_TOOLS } = await import('@/lib/aria-tools')

beforeEach(() => { state.rows = []; state.missingTable = false; state.owner = null; state.posRole = null; state.customRoles = []; state.writes = [] })

describe('PARITY-10 P4 · the catalogue and the ceiling', () => {
  it('lists every one of Aria\'s chat tools, exactly once', () => {
    const tools = ARIA_POS_TOOLS.map(t => (t as { name: string }).name).sort()
    expect(P.TOOL_CATALOGUE.map(t => t.name).sort()).toEqual(tools)
  })
  it('a tool that sends, spends or changes a price can never be "use freely" — not offered, not saved, not read back', async () => {
    for (const t of ['send_sms_now', 'send_email_now', 'update_product_price']) {
      expect(P.allowedModes(t), t).toEqual(['ask', 'never'])
      expect(P.clampMode(t, 'read'), t).toBe('ask')
    }
    expect(await P.setToolPermission('b1', 'u1', 'send_sms_now', 'read')).toMatchObject({ ok: false, status: 400 })
    expect(state.writes).toEqual([])
  })
  it('the defaults are today\'s behaviour: with nothing saved, the gate stops no tool', async () => {
    const gate = P.makeTurnToolGate('b1', null)
    for (const t of P.TOOL_CATALOGUE) expect(await gate(t.name), t.name).toBeNull()
  })
})

describe('PARITY-10 P4 · the owner\'s settings', () => {
  it('Never blocks the tool; Ask me makes Aria ask first; a tool outside the catalogue passes through', async () => {
    state.rows = [{ business_id: 'b1', tool_name: 'web_search', mode: 'never' }, { business_id: 'b1', tool_name: 'query_customers', mode: 'ask' }]
    const gate = P.makeTurnToolGate('b1', null)
    expect(await gate('web_search')).toMatchObject({ not_executed: true, blocked_by_owner_setting: true })
    expect(await gate('query_customers')).toMatchObject({ not_executed: true, requires_confirmation: true })
    expect(await gate('query_sales')).toBeNull()
    expect(await gate('xero_list_invoices')).toBeNull()
  })
  it('another business\'s settings never apply', async () => {
    state.rows = [{ business_id: 'b2', tool_name: 'web_search', mode: 'never' }]
    expect(await P.getToolPermission('b1', 'web_search')).toEqual({ tool: 'web_search', mode: 'read', source: 'default' })
  })
  it('before DDL 14 is applied: reads fall back to the defaults, saving says it is not switched on', async () => {
    state.missingTable = true
    expect((await P.loadToolPermissions('b1')).stored).toBe(false)
    expect(await P.makeTurnToolGate('b1', null)('web_search')).toBeNull()
    expect(await P.setToolPermission('b1', 'u1', 'web_search', 'never')).toMatchObject({ ok: false, status: 503 })
  })
  it('an unknown tool asks by default (the shared entry point for the connectors sprint)', async () => {
    expect(await P.getToolPermission('b1', 'some_connector_tool')).toEqual({ tool: 'some_connector_tool', mode: 'ask', source: 'default' })
  })
})

describe('PARITY-10 P4 · staff role gates', () => {
  it('a cashier cannot have Aria read customer records or reports; the owner can; a manager can', async () => {
    state.posRole = 'cashier'
    const cashier = P.makeTurnToolGate('b1', 'staff-user')
    expect(await cashier('query_customers')).toMatchObject({ not_executed: true, blocked_by_role: true })
    expect(await cashier('query_sales')).toMatchObject({ blocked_by_role: true })
    expect(await cashier('query_inventory')).toBeNull() // no role permission needed
    state.posRole = 'manager'
    expect(await P.makeTurnToolGate('b1', 'staff-user')('query_customers')).toBeNull()
    state.posRole = null; state.owner = 'owner-user'
    expect(await P.makeTurnToolGate('b1', 'owner-user')('query_customers')).toBeNull()
  })
  it('a custom role\'s own permissions are honoured over the defaults', async () => {
    state.posRole = 'barista_lead'
    state.customRoles = [{ permissions: { can_view_reports: true } }]
    expect(await P.roleAllows('b1', 'barista_lead', 'can_view_reports')).toBe(true)
    expect(await P.roleAllows('b1', 'barista_lead', 'can_manage_staff')).toBe(false)
  })
})
