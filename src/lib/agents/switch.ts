/**
 * IS THIS AGENT ON? The one place every agent, timed job and send asks (MS-OFF-SWITCH, 27 Dec 2026).
 *
 * The off button on the Agents page saved `config.enabled`; the agents read the `enabled` column. So "off" reached nobody. Now:
 *   off        if EITHER place says off. An owner who pressed it before is obeyed from the first run.
 *   on         if neither says off. No row at all is on, as it always was.
 *   not known  if the setting cannot be read: treated as off, because "could not check" is no reason to message a customer.
 * And acting without asking needs BOTH places to say 'auto': the agent's own setting, and the `mode` the owner sets for the whole shop
 * (/api/aria/autonomy), which these agents never looked at.
 *
 * Read with the service client on purpose: through a session client a row hidden by row security looks like no row, which means "on".
 * It reads one shop's switch, for a business id the caller has already checked. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ariaStopped } from '@/lib/aria/stop-all'

export interface SwitchRow { enabled?: boolean | null; mode?: string | null; config?: unknown; auto_approve_below_cents?: number | null }
export interface AgentSwitch { on: boolean; /** false = it could not be read. */ known: boolean; mode: string | null; config: Record<string, unknown>; auto_approve_below_cents: number }
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {})

export const switchedOn = (row: SwitchRow | null | undefined): boolean => row?.enabled !== false && obj(row?.config).enabled !== false
/** May it act without asking? `key` = where that agent keeps its own mode. */
export const actsAlone = (s: Pick<AgentSwitch, 'on' | 'mode' | 'config'>, key: 'mode' | 'response_mode' = 'mode'): boolean => s.on && s.mode === 'auto' && s.config[key] === 'auto'
export const asSwitch = (row: SwitchRow | null | undefined): AgentSwitch => ({ on: switchedOn(row), known: true, mode: row?.mode ?? null, config: obj(row?.config), auto_approve_below_cents: row?.auto_approve_below_cents ?? 0 })
const NOT_KNOWN: AgentSwitch = { on: false, known: false, mode: null, config: {}, auto_approve_below_cents: 0 }

export async function agentSwitch(businessId: string, agentType: string): Promise<AgentSwitch> {
  try {
    const { data, error } = await supabaseAdmin.from('agent_settings').select('enabled,mode,config,auto_approve_below_cents').eq('business_id', businessId).eq('agent_type', agentType).limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    const s = asSwitch(data as SwitchRow | null)
    // M11P3 — "Stop everything" is above every agent's own switch.
    return s.on && await ariaStopped(businessId) ? { ...s, on: false } : s
  } catch (e) {
    console.error('[agent-switch] could not be read, so it does not run:', agentType, e instanceof Error ? e.message : e)
    return { ...NOT_KNOWN }
  }
}
export const agentOn = async (businessId: string, agentType: string): Promise<boolean> => (await agentSwitch(businessId, agentType)).on

/** The row to write when an owner saves settings: what is there already is kept, and on or off goes in BOTH places. `config` null = leave it. */
export function mergeSwitch(existing: SwitchRow | null | undefined, patch: { enabled?: unknown; config?: unknown }): { config: Record<string, unknown>; enabled?: boolean } {
  const config = { ...obj(existing?.config), ...obj(patch.config) }, said = typeof patch.enabled === 'boolean' ? patch.enabled : typeof obj(patch.config).enabled === 'boolean' ? obj(patch.config).enabled as boolean : undefined
  return said === undefined ? { config } : { config: { ...config, enabled: said }, enabled: said }
}
