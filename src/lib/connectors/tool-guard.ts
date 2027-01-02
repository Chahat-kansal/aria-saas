import { supabaseAdmin } from '@/lib/supabase-admin'
import { startOfDayAEST } from '@/lib/date-au'
import type { McpToolInfo } from './mcp-client'

/**
 * M49 — two things that hold a connected tool back, both kept on the connection (pos_oauth_integrations.config, no new column):
 *   changed_tools  a custom server's tool whose definition is no longer what the owner approved. Paused until they look.
 *   tool_caps      how many times a day Aria may use a tool. Counted from the audit rows the broker already writes.
 */
export interface ChangedTool { now: McpToolInfo | null; seen_at: string }
type Config = Record<string, unknown> | null | undefined

/** Keyed by the server's own tool name. */
export const changedOf = (config: Config): Record<string, ChangedTool> => (config?.changed_tools && typeof config.changed_tools === 'object' ? config.changed_tools as Record<string, ChangedTool> : {})
export const isPaused = (config: Config, fullName: string): boolean => fullName.startsWith('mcp__') && fullName.split('__').slice(2).join('__') in changedOf(config)

export const MAX_TOOL_CAP = 500
export const validToolCap = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_TOOL_CAP
export function toolCap(config: Config, fullName: string): number | null {
  const v = (config?.tool_caps as Record<string, unknown> | undefined)?.[fullName]
  return validToolCap(v) ? v : null
}

/** Uses that reached the service since the shop's own midnight. Throws when it cannot be counted. */
export async function usesToday(businessId: string, fullName: string, tz: string): Promise<number> {
  const { count, error } = await supabaseAdmin.from('audit_logs').select('id', { count: 'exact', head: true })
    .eq('business_id', businessId).eq('action', 'connector.tool_call').eq('metadata->>tool', fullName).in('metadata->>outcome', ['ok', 'error'])
    .gte('created_at', startOfDayAEST(undefined, tz).toISOString())
  if (error || typeof count !== 'number') throw new Error('uses not counted: ' + (error?.message ?? 'no count'))
  return count
}
