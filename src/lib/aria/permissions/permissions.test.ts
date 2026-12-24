import { describe, it, expect, vi, beforeEach } from 'vitest'

/** PARITY-10 P4 — per-tool Read / Ask / Never, the send/money ceiling, defaults = today, staff role gates. */
const state = vi.hoisted(() => ({ failRead: false, owner: null as string | null, posRole: null as string | null, customRoles: [] as Array<Record<string, unknown>>, docs: {} as Record<string, unknown> }))

// FEAT-186 — settings live in one document per business (agent_settings) instead of a table that was never applied.
vi.mock('@/lib/inbox/store', () => ({
  loadDoc: async (bid: string, type: string) => { if (state.failRead) throw new Error('down'); return { config: state.docs[bid + ':' + type] ?? null, updatedAt: null } },
  mutateDoc: async (bid: string, type: string, norm: (r: unknown) => unknown, change: (d: unknown) => { doc: unknown; result?: unknown }) => {
    const r = change(norm(state.docs[bid + ':' + type] ?? null)); state.docs[bid + ':' + type] = JSON.parse(JSON.stringify(r.doc)); return { doc: r.doc, result: r.result }
  },
}))
vi.mock('@/lib/supabase-admin', () => {
  function query(table: string) {
    const eqs: Array<[string, unknown]> = []
    const result = () => {
      if (table === 'businesses') return { data: state.owner && eqs.some(([c, v]) => c === 'user_id' && v === state.owner) ? [{ id: 'b1' }] : [], error: null }
      if (table === 'pos_users') return { data: state.posRole ? [{ role: state.posRole }] : [], error: null }
      if (table === 'pos_custom_roles') return { data: state.customRoles, error: null }
      return { data: [], error: null }
    }
    const q: Record<string, unknown> = {
      select: () => q, limit: () => q, or: () => q,
      eq: (c: string, v: unknown) => { eqs.push([c, v]); return q },
      maybeSingle: async () => { const r = result(); return { data: r.data[0] ?? null, error: r.error } },
      then: (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res),
    }
    return q
  }
  return { supabaseAdmin: { from: (t: string) => query(t) } }
})
const saved = (bid: string, modes: Record<string, string>) => { state.docs[bid + ':aria_tool_permissions'] = { modes } }

const P = await import('./index')
const { ARIA_POS_TOOLS } = await import('@/lib/aria-tools')

beforeEach(() => { state.docs = {}; state.failRead = false; state.owner = null; state.posRole = null; state.customRoles = [] })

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
    expect(await P.setToolPermission('b1', 'send_sms_now', 'read')).toMatchObject({ ok: false, status: 400 })
    expect(state.docs).toEqual({})
    // A hand-edited row cannot get past the ceiling either.
    saved('b1', { send_sms_now: 'read' })
    expect(await P.getToolPermission('b1', 'send_sms_now')).toMatchObject({ mode: 'ask' })
  })
  it('the defaults are today\'s behaviour: with nothing saved, the gate stops no tool', async () => {
    const gate = P.makeTurnToolGate('b1', null)
    for (const t of P.TOOL_CATALOGUE) expect(await gate(t.name), t.name).toBeNull()
  })
})

describe('PARITY-10 P4 · the owner\'s settings', () => {
  it('Never blocks the tool; Ask me makes Aria ask first; a tool outside the catalogue passes through', async () => {
    saved('b1', { web_search: 'never', query_customers: 'ask' })
    const gate = P.makeTurnToolGate('b1', null)
    expect(await gate('web_search')).toMatchObject({ not_executed: true, blocked_by_owner_setting: true })
    expect(await gate('query_customers')).toMatchObject({ not_executed: true, requires_confirmation: true })
    expect(await gate('query_sales')).toBeNull()
    expect(await gate('xero_list_invoices')).toBeNull()
  })
  it('another business\'s settings never apply', async () => {
    saved('b2', { web_search: 'never' })
    expect(await P.getToolPermission('b1', 'web_search')).toEqual({ tool: 'web_search', mode: 'read', source: 'default' })
  })
  it('a change is saved, read back by the next turn, and leaves the other settings alone', async () => {
    saved('b1', { get_reviews: 'never' })
    expect(await P.setToolPermission('b1', 'web_search', 'never')).toEqual({ ok: true, mode: 'never' })
    const gate = P.makeTurnToolGate('b1', null)
    expect(await gate('web_search')).toMatchObject({ blocked_by_owner_setting: true })
    expect(await gate('get_reviews')).toMatchObject({ blocked_by_owner_setting: true })
  })
  it('a failed read is an error for the settings page and today\'s defaults for a turn', async () => {
    state.failRead = true
    await expect(P.loadToolPermissions('b1')).rejects.toThrow()
    expect(await P.makeTurnToolGate('b1', null)('web_search')).toBeNull()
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
