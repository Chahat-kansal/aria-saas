import { capabilityAllowed, capabilityOffText } from '@/lib/aria/capabilities'
import type { Tool } from '@anthropic-ai/sdk/resources/messages'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { CONNECTORS, knownIntegrationKeys, type ConnectorTool } from './catalog'
import { effectiveMode, type PermissionMode } from './permissions'
import { brokerCall } from './broker'
import { customToolsOf } from './custom-tools'
import { isPaused } from './tool-guard'
import { SAFE_CONNECTION_COLUMNS, type ConnectionRow } from './vault'

/**
 * PARITY-11 P3 — HOW ASK USES CONNECTED SERVICES WITHOUT A BIG PROMPT (tool search / defer).
 *
 * Ask is handed TWO small tools, and only when the business has at least one connection:
 *   connector_search(query)      → the few connected tools that fit, WITH their input schemas
 *   connector_call(tool, input)  → runs one of them through the broker (permissions, proposals, audit)
 * A business with Gmail + Calendar + Xero + Drive connected adds ~400 tokens to a turn, not the ~3,000
 * that 20 eager tool definitions would — and the tool set the model sees never grows with the
 * directory (the 2026 "keep the active MCP set small" finding, connector-architecture memory note).
 *
 * Neither tool ever carries a credential: tokens stay in the vault and the broker scrubs results.
 */

export const CONNECTOR_SEARCH_TOOL: Tool = {
  name: 'connector_search',
  description: 'Find tools in the owner\'s CONNECTED outside services (email, calendar, accounting/Xero, Drive files, Slack, online store, custom connectors). Use for questions about their inbox, calendar, invoices/bills in their accounting software, files, or to send/save something there. Returns matching tool names with input schemas; then use connector_call.',
  input_schema: { type: 'object', properties: { query: { type: 'string', description: 'what you need, e.g. "calendar thursday", "unpaid invoices", "supplier email milk", "save to drive"' } }, required: ['query'] },
}

export const CONNECTOR_CALL_TOOL: Tool = {
  name: 'connector_call',
  description: 'Run one connected-service tool found by connector_search. Reads return data. Anything that sends, posts, saves or changes something becomes an approval request for the owner — say so plainly; never claim it was done.',
  input_schema: { type: 'object', properties: { tool: { type: 'string' }, input: { type: 'object' } }, required: ['tool'] },
}

export const CONNECTOR_ASK_TOOLS: Tool[] = [CONNECTOR_SEARCH_TOOL, CONNECTOR_CALL_TOOL]
export const CONNECTOR_ASK_TOOL_NAMES = new Set(CONNECTOR_ASK_TOOLS.map(t => t.name))

export interface AvailableTool extends ConnectorTool { mode: PermissionMode; service: string }

async function connectedRows(businessId: string): Promise<ConnectionRow[]> {
  const { data, error } = await supabaseAdmin.from('pos_oauth_integrations')
    .select(SAFE_CONNECTION_COLUMNS).eq('business_id', businessId).eq('status', 'connected')
  if (error) throw new Error('could not read connections: ' + error.message)
  const known = new Set(knownIntegrationKeys())
  return ((data ?? []) as unknown as ConnectionRow[]).filter(r => known.has(r.integration_key) || r.integration_key.startsWith('mcp_custom_'))
}

async function hasShopify(businessId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('shopify_connections').select('business_id').eq('business_id', businessId).not('access_token', 'is', null).limit(1).maybeSingle()
  if (error) { console.error('[connectors] shopify check failed:', error.message); return false }
  return !!data
}

/** Every tool this business can use right now (Never-tools left out — Aria is not even shown them). */
export async function availableConnectorTools(businessId: string): Promise<AvailableTool[]> {
  const rows = await connectedRows(businessId)
  const out: AvailableTool[] = []
  for (const def of CONNECTORS) {
    if (def.connect.kind === 'partner' || def.connect.kind === 'custom_mcp') continue
    const row = rows.find(r => r.integration_key === def.integrationKey)
    const connected = !!row || (def.key === 'shopify' && await hasShopify(businessId))
    if (!connected) continue
    for (const t of def.tools) {
      const mode = effectiveMode(t, def.trust, row?.config)
      if (mode !== 'never') out.push({ ...t, mode, service: def.name })
    }
  }
  for (const row of rows.filter(r => r.integration_key.startsWith('mcp_custom_'))) {
    for (const t of customToolsOf(row)) {
      const mode = effectiveMode(t, 'external_unverified', row.config)
      if (mode !== 'never' && !isPaused(row.config, t.name)) out.push({ ...t, mode, service: String(row.config?.label ?? 'Custom connector') })
    }
  }
  return out
}

/** Cheap per-turn check: should Ask be handed the two connector tools at all? */
export async function businessHasConnectors(businessId: string): Promise<boolean> {
  // PARITY-14+15 P2 — the owner's "Connected services" switch: off → Ask is not handed the tools at all.
  if (!(await capabilityAllowed(businessId, 'connectors'))) return false
  try {
    if ((await connectedRows(businessId)).length > 0) return true
    return await hasShopify(businessId)
  } catch (e) {
    console.error('[connectors] availability check failed (turn continues without connectors):', (e as Error).message)
    return false
  }
}

const WORDS = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1)
const SYNONYMS: Record<string, string[]> = {
  email: ['gmail', 'outlook', 'mail', 'inbox'], mail: ['gmail', 'outlook', 'email'], inbox: ['gmail', 'outlook', 'mail'],
  calendar: ['gcal', 'events', 'outlook'], meeting: ['calendar', 'event'], schedule: ['calendar', 'events'],
  invoice: ['xero', 'myob', 'invoices'], invoices: ['xero', 'myob'], unpaid: ['invoices', 'owing'], bill: ['bills', 'xero'], bills: ['xero'], owe: ['bills', 'unpaid'], accounting: ['xero', 'myob'],
  file: ['drive', 'onedrive', 'files'], files: ['drive', 'onedrive'], document: ['drive', 'doc'], doc: ['drive'], sheet: ['drive'], attachment: ['gmail', 'attachments'],
  slack: ['slack'], team: ['slack'], orders: ['shopify'], online: ['shopify'], payments: ['square'], square: ['square'],
}

export function rankTools(tools: AvailableTool[], query: string, limit = 5): AvailableTool[] {
  const q = WORDS(query)
  const expanded = new Set([...q, ...q.flatMap(w => SYNONYMS[w] ?? [])])
  const scored = tools.map(t => {
    const hay = new Set(WORDS(`${t.name} ${t.label} ${t.description} ${t.service} ${t.connector}`))
    let score = 0
    for (const w of expanded) if (hay.has(w)) score += q.includes(w) ? 2 : 1
    return { t, score }
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || (a.t.access === 'read' ? -1 : 1))
  return scored.slice(0, limit).map(x => x.t)
}

export async function handleConnectorAskTool(name: string, input: unknown, businessId: string, userId: string | null = null, personalRead = false): Promise<unknown> {
  const inp = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  // PARITY-14+15 P2 — and refused at execution too (a model that remembers the tool names gets nothing).
  if ((name === 'connector_search' || name === 'connector_call') && !(await capabilityAllowed(businessId, 'connectors'))) {
    return { error: capabilityOffText('connectors'), disabled: true }
  }
  if (name === 'connector_search') {
    const tools = await availableConnectorTools(businessId)
    if (tools.length === 0) return { tools: [], message: 'No outside services are connected. The owner can connect Gmail, Google Calendar, Drive, Outlook, Xero, MYOB, Slack and more in Settings › Connections.' }
    const hits = rankTools(tools, String(inp.query ?? ''))
    const list = hits.length > 0 ? hits : tools.slice(0, 5)
    return {
      tools: list.map(t => ({ tool: t.name, service: t.service, does: t.description, kind: t.access, permission: t.mode === 'always' ? 'runs now' : 'needs the owner\'s approval first', input_schema: t.input_schema })),
      connected_services: [...new Set(tools.map(t => t.service))],
    }
  }
  if (name === 'connector_call') {
    const tool = String(inp.tool ?? '')
    const args = (inp.input && typeof inp.input === 'object' && !Array.isArray(inp.input) ? inp.input : {}) as Record<string, unknown>
    return brokerCall({ businessId, tool, input: args, via: 'ask', userId, personalRead })
  }
  return { error: 'unknown connector tool' }
}
