import { supabaseAdmin } from '@/lib/supabase-admin'
import { startOfDayAEST } from '@/lib/date-au'
import { ARIA_MCP_TOOLS } from './mcp-server'

/**
 * M51 — how much each key is used, and the last calls, from the audit rows the MCP server already writes. A row holds the tool, the NAMES of
 * what was sent and how it went. It never held a key, a value or an answer, so nothing here can show one.
 */
export interface KeyUse { today: number | null; month: number | null }
export interface McpCall { at: string; key_id: string | null; tool: string; sent: string[]; outcome: 'ok' | 'bad_args' | 'error'; ms: number | null }

const calls = () => supabaseAdmin.from('audit_logs')
async function count(businessId: string, tokenId: string, since: string): Promise<number | null> {
  const { count: n, error } = await calls().select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('action', 'mcp.tool_call').eq('metadata->>token_id', tokenId).gte('created_at', since)
  if (error || typeof n !== 'number') { console.error('[mcp] uses not counted:', error?.message ?? 'no count'); return null }
  return n
}
/** Per key: calls since the shop's midnight, and in the last 30 days. Null = could not be counted. */
export async function mcpUse(businessId: string, tokenIds: string[], tz: string): Promise<Record<string, KeyUse>> {
  const day = startOfDayAEST(undefined, tz).toISOString(), month = new Date(Date.now() - 30 * 86_400_000).toISOString()
  return Object.fromEntries(await Promise.all(tokenIds.map(async id => { const [t, m] = await Promise.all([count(businessId, id, day), count(businessId, id, month)]); return [id, { today: t, month: m }] as const })))
}

const KNOWN: ReadonlySet<string> = new Set(ARIA_MCP_TOOLS.map(t => t.name))
/** A name somebody sent: kept only when it looks like a name, so a key pasted in the wrong place is not put on a screen. */
const plainName = (v: unknown): string => (typeof v === 'string' && /^[a-z][a-z_]{0,29}$/i.test(v) ? v : 'not shown')

export async function recentMcpCalls(businessId: string, tokenId: string | null, limit = 50): Promise<McpCall[]> {
  let q = calls().select('created_at, metadata').eq('business_id', businessId).eq('action', 'mcp.tool_call')
  if (tokenId) q = q.eq('metadata->>token_id', tokenId)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error('calls not read: ' + error.message)
  return ((data ?? []) as Array<{ created_at: string; metadata: Record<string, unknown> | null }>).map(r => {
    const m = r.metadata ?? {}
    return {
      at: r.created_at, key_id: typeof m.token_id === 'string' ? m.token_id : null, tool: KNOWN.has(String(m.tool)) ? String(m.tool) : 'a tool Aria does not have',
      sent: Array.isArray(m.arg_keys) ? m.arg_keys.slice(0, 10).map(plainName) : [], outcome: m.outcome === 'ok' || m.outcome === 'bad_args' ? m.outcome : 'error', ms: typeof m.ms === 'number' ? m.ms : null,
    }
  })
}
