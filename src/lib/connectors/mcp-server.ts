import { loadTeamDays } from '@/lib/staff/rostered'
import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getRevenueSnapshot, getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { businessNow } from '@/lib/date-au'
import { createDecision } from '@/lib/decisions/createDecision'

/**
 * PARITY-11 P4 — ARIA AS AN MCP SERVER (I7). The owner's own Claude / ChatGPT / any MCP client can ask
 * about their business: today's or a period's takings, stock, the roster. READ-ONLY. The one tool that
 * asks for a change, `propose_action`, only ever creates a proposal in the owner's Decisions queue.
 *
 * TOKENS. The owner creates and revokes them in Settings › Connections. A token is shown ONCE; only
 * its SHA-256 is stored (pos_oauth_integrations row integration_key='aria_mcp_server', config.tokens —
 * no new schema). Format `aria_mcp_<row id hex>_<32 random bytes, base64url>`: the row id finds the
 * business's row, the hash comparison (constant-time) authenticates. A token can only ever reach the
 * business that minted it — every tool takes its business id from the token, never from arguments.
 *
 * Every call writes one audit_logs row (action 'mcp.tool_call', tool name + argument NAMES).
 */

export const MCP_SERVER_KEY = 'aria_mcp_server'
const MAX_TOKENS = 10
const PROTOCOL_VERSION = '2025-06-18'

export interface StoredMcpToken { id: string; name: string; sha256: string; hint: string; created_at: string; last_used_at: string | null; revoked_at: string | null }
export interface McpTokenView { id: string; name: string; hint: string; created_at: string; last_used_at: string | null; revoked: boolean }

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const view = (t: StoredMcpToken): McpTokenView => ({ id: t.id, name: t.name, hint: t.hint, created_at: t.created_at, last_used_at: t.last_used_at, revoked: !!t.revoked_at })

async function serverRow(businessId: string): Promise<{ id: string; config: Record<string, unknown> } | null> {
  const { data, error } = await supabaseAdmin.from('pos_oauth_integrations').select('id, config')
    .eq('business_id', businessId).eq('integration_key', MCP_SERVER_KEY).limit(1).maybeSingle()
  if (error) throw new Error('could not read MCP tokens: ' + error.message)
  return data ? { id: data.id as string, config: (data.config as Record<string, unknown> | null) ?? {} } : null
}

export async function listMcpTokens(businessId: string): Promise<McpTokenView[]> {
  const row = await serverRow(businessId)
  return ((row?.config.tokens as StoredMcpToken[] | undefined) ?? []).map(view)
}

/** Mint a token. Returns the plaintext ONCE (never stored, never logged). */
export async function createMcpToken(businessId: string, name: string): Promise<{ token: string; view: McpTokenView }> {
  let row = await serverRow(businessId)
  if (!row) {
    const { data, error } = await supabaseAdmin.from('pos_oauth_integrations').insert({
      business_id: businessId, integration_key: MCP_SERVER_KEY, status: 'connected', config: { tokens: [] },
      external_account_name: 'Aria MCP server', updated_at: new Date().toISOString(),
    }).select('id, config').maybeSingle()
    if (error || !data) throw new Error('could not create the MCP server entry: ' + (error?.message ?? 'no row'))
    row = { id: data.id as string, config: (data.config as Record<string, unknown> | null) ?? {} }
  }
  const tokens = ((row.config.tokens as StoredMcpToken[] | undefined) ?? [])
  if (tokens.filter(t => !t.revoked_at).length >= MAX_TOKENS) throw new Error(`You already have ${MAX_TOKENS} active keys — revoke one first.`)
  const secret = randomBytes(32).toString('base64url')
  const token = `aria_mcp_${row.id.replace(/-/g, '')}_${secret}`
  const stored: StoredMcpToken = { id: randomBytes(8).toString('hex'), name: (name || 'My AI assistant').slice(0, 60), sha256: sha(token), hint: '…' + secret.slice(-4), created_at: new Date().toISOString(), last_used_at: null, revoked_at: null }
  const { error } = await supabaseAdmin.from('pos_oauth_integrations')
    .update({ config: { ...row.config, tokens: [...tokens, stored] }, status: 'connected', updated_at: new Date().toISOString() })
    .eq('id', row.id).eq('business_id', businessId)
  if (error) throw new Error('could not save the key: ' + error.message)
  return { token, view: view(stored) }
}

export async function revokeMcpToken(businessId: string, tokenId: string): Promise<boolean> {
  const row = await serverRow(businessId)
  const tokens = ((row?.config.tokens as StoredMcpToken[] | undefined) ?? [])
  if (!row || !tokens.some(t => t.id === tokenId && !t.revoked_at)) return false
  const next = tokens.map(t => (t.id === tokenId ? { ...t, revoked_at: new Date().toISOString() } : t))
  const { error } = await supabaseAdmin.from('pos_oauth_integrations')
    .update({ config: { ...row.config, tokens: next }, updated_at: new Date().toISOString() }).eq('id', row.id).eq('business_id', businessId)
  if (error) throw new Error('could not revoke: ' + error.message)
  return true
}

/** Bearer token → { businessId, tokenId }, or null. Constant-time hash comparison. */
export async function authenticateMcpToken(token: string | null | undefined): Promise<{ businessId: string; tokenId: string } | null> {
  const m = /^aria_mcp_([0-9a-f]{32})_([A-Za-z0-9_-]{43})$/.exec(token ?? '')
  if (!m) return null
  const rowId = `${m[1].slice(0, 8)}-${m[1].slice(8, 12)}-${m[1].slice(12, 16)}-${m[1].slice(16, 20)}-${m[1].slice(20)}`
  const { data, error } = await supabaseAdmin.from('pos_oauth_integrations').select('id, business_id, config, status')
    .eq('id', rowId).eq('integration_key', MCP_SERVER_KEY).limit(1).maybeSingle()
  if (error) throw new Error('token lookup failed: ' + error.message)
  if (!data || data.status !== 'connected') return null
  const want = Buffer.from(sha(token!), 'hex')
  const tokens = (((data.config as Record<string, unknown> | null)?.tokens as StoredMcpToken[] | undefined) ?? [])
  const hit = tokens.find(t => !t.revoked_at && t.sha256.length === 64 && timingSafeEqual(Buffer.from(t.sha256, 'hex'), want))
  if (!hit) return null
  // last_used_at — best effort, at most once a minute per token.
  if (!hit.last_used_at || Date.now() - Date.parse(hit.last_used_at) > 60_000) {
    const next = tokens.map(t => (t.id === hit.id ? { ...t, last_used_at: new Date().toISOString() } : t))
    const { error: upErr } = await supabaseAdmin.from('pos_oauth_integrations').update({ config: { ...(data.config as object), tokens: next } }).eq('id', data.id)
    if (upErr) console.error('[mcp] last_used update failed:', upErr.message)
  }
  return { businessId: data.business_id as string, tokenId: hit.id }
}

/* ── tools ─────────────────────────────────────────────────────────────────────────────────── */

const ymd = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
export const ARIA_MCP_TOOLS = [
  { name: 'revenue_snapshot', title: 'Takings for one day', description: 'Completed-sale takings and number of sales for one day (venue local date; default today). Verified sum of real sales.', inputSchema: { type: 'object', properties: { date: ymd } }, annotations: { readOnlyHint: true } },
  { name: 'revenue_range', title: 'Takings for a period', description: 'Completed-sale takings and sale count between two venue-local dates inclusive.', inputSchema: { type: 'object', properties: { from: ymd, to: ymd }, required: ['from', 'to'] }, annotations: { readOnlyHint: true } },
  { name: 'stock_levels', title: 'Stock on hand', description: 'Products with stock on hand and reorder point. low_stock_only=true returns only items at or below their reorder point.', inputSchema: { type: 'object', properties: { low_stock_only: { type: 'boolean' }, limit: { type: 'number' } } }, annotations: { readOnlyHint: true } },
  { name: 'roster', title: 'Roster', description: 'Rostered shifts between two venue-local dates (default: the next 7 days).', inputSchema: { type: 'object', properties: { from: ymd, to: ymd } }, annotations: { readOnlyHint: true } },
  { name: 'propose_action', title: 'Propose something to the owner', description: 'Ask the owner to approve a change (a price, an order, a message). Creates a PROPOSAL in Aria\'s Decisions queue. Nothing changes unless the owner approves it in Aria.', inputSchema: { type: 'object', properties: { title: { type: 'string' }, details: { type: 'string' } }, required: ['title'] }, annotations: { readOnlyHint: false, destructiveHint: false } },
] as const

const isYmd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
function addDays(d: string, n: number): string { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

export async function runAriaMcpTool(businessId: string, name: string, args: Record<string, unknown>): Promise<unknown> {
  const tz = await resolveBusinessTimezone(businessId)
  const today = businessNow(tz).date
  switch (name) {
    case 'revenue_snapshot': {
      const r = await getRevenueSnapshot(businessId, isYmd(args.date) ? args.date : today, tz)
      return { date: r.date, takings_aud: r.revenue, sales: r.transaction_count, basis: 'completed sales, venue-local day', timezone: tz }
    }
    case 'revenue_range': {
      if (!isYmd(args.from) || !isYmd(args.to) || args.from > args.to) throw new McpArgError('from and to must be YYYY-MM-DD with from ≤ to')
      const r = await getRevenueForRange(businessId, args.from, args.to, tz)
      return { from: r.start_date, to: r.end_date, takings_aud: r.revenue, sales: r.transaction_count, basis: 'completed sales, venue-local days', timezone: tz }
    }
    case 'stock_levels': {
      const { executePOSTool } = await import('@/lib/aria-tools')
      const r = await executePOSTool('query_inventory', { low_stock_only: args.low_stock_only === true, limit: Math.min(Number(args.limit) || 100, 200) }, businessId) as { products?: Array<Record<string, unknown>>; count?: number }
      return { products: (r.products ?? []).map(p => ({ name: p.name, sku: p.sku ?? null, on_hand: p.stock_quantity ?? null, reorder_point: p.reorder_point ?? null, category: p.category ?? null })), count: r.count ?? 0 }
    }
    case 'roster': {
      const from = isYmd(args.from) ? args.from : today
      const to = isYmd(args.to) ? args.to : addDays(from, 6)
      // TEAM-1 — the roster people work is pos_rosters. This read only staff_shifts, which is empty, so a connected AI was told nobody was on.
      const tz = await resolveBusinessTimezone(businessId), team = await loadTeamDays(businessId, from, to, tz)
      return {
        from, to, times: 'venue local time',
        shifts: team.shifts.filter(s => s.published).slice(0, 500).map(s => ({ date: s.start_time.slice(0, 10), start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16), role: s.role, staff: s.staff_name, break_minutes: s.break_minutes, confirmed: s.confirmed_by_staff, cannot_work: !!s.declined_at })),
        open_shifts: team.open.map(o => ({ date: o.date, start: o.start_time.slice(11, 16), end: o.end_time.slice(11, 16), role: o.role })),
      }
    }
    case 'propose_action': {
      const title = String(args.title ?? '').trim().slice(0, 140)
      if (!title) throw new McpArgError('title is required')
      const id = await createDecision({
        business_id: businessId, domain: 'growth', kind: 'mcp_proposal', title: `From your AI assistant: ${title}`,
        subtitle: String(args.details ?? '').slice(0, 1000) || 'Suggested by an AI assistant you connected. Nothing changes unless you act on it.',
        payload: { source: 'aria_mcp_server', details: String(args.details ?? '').slice(0, 4000) },
        priority: 'routine', category: 'connector', action_type: 'mcp_proposal', agent_type: 'aria_mcp_server', triggered_by: 'aria_mcp_server', actor: 'aria',
      })
      if (!id) throw new Error('could not save the proposal')
      return { proposed: true, decision_id: id, note: 'Saved to the owner\'s Decisions queue. Nothing has changed.' }
    }
  }
  throw new McpArgError('Unknown tool: ' + name)
}

export class McpArgError extends Error {}

interface RpcReq { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }

/** Handle one JSON-RPC message for an authenticated business. Returns null for notifications. */
export async function handleMcpMessage(businessId: string, tokenId: string, msg: RpcReq): Promise<Record<string, unknown> | null> {
  const id = msg.id ?? null
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result })
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid request')
  if (msg.id === undefined) return null // notification (e.g. notifications/initialized)
  switch (msg.method) {
    case 'initialize':
      return ok({ protocolVersion: PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'aria-os', version: '1.0.0' }, instructions: 'Read-only access to one business in Aria. Figures are computed from completed sales. Changes can only be proposed (propose_action) — the owner approves them in Aria.' })
    case 'ping': return ok({})
    case 'tools/list': return ok({ tools: ARIA_MCP_TOOLS })
    case 'tools/call': {
      const name = String(msg.params?.name ?? '')
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Record<string, unknown>
      let outcome = 'ok'
      const t0 = Date.now()
      try {
        const data = await runAriaMcpTool(businessId, name, args)
        return ok({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError: false })
      } catch (e) {
        outcome = e instanceof McpArgError ? 'bad_args' : 'error'
        return ok({ content: [{ type: 'text', text: e instanceof McpArgError ? e.message : 'Aria could not answer that right now.' }], isError: true })
      } finally {
        const { error } = await supabaseAdmin.from('audit_logs').insert({ business_id: businessId, user_id: null, action: 'mcp.tool_call', resource_type: 'aria_mcp_server', metadata: { tool: name.slice(0, 60), token_id: tokenId, arg_keys: Object.keys(args).slice(0, 10).map(k => k.slice(0, 40)), outcome, ms: Date.now() - t0 } })
        if (error) console.error('[mcp] audit insert failed:', error.message)
      }
    }
  }
  return fail(-32601, 'Method not found')
}
