import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * PARITY-14+15 P2 (P3, P9) — THE OWNER'S CAPABILITY SWITCHES, AND THE DEFAULT ANSWER DEPTH PER ROLE.
 *
 * One switch per capability that costs money, reaches outside Aria, or makes something shareable:
 *   web_search · voice · connectors · artifacts · sharing · browser_helper · errands (ARIA-PHONE-7, starts OFF)
 * Defaults keep today's behaviour exactly (RULE 0): everything that works today stays ON until the
 * owner turns it off. The browser helper is NEW and reaches supplier websites with the owner's logins,
 * so it starts OFF — the owner turns it on deliberately.
 *
 * STORAGE (no new schema): one agent_settings row per business, agent_type 'owner_capabilities',
 * enabled=false (so autonomy / council / cron readers that filter enabled rows never see it — the same
 * pattern PARITY-12 uses for 'owner_channels'), config = { capabilities: {...}, default_depth: {...} }.
 *
 * GATES ARE AT THE EXECUTION LAYER, not only the UI: runWebSearch, the connector Ask tools, the voice
 * routes, startArtifact's two callers, share creation and the browser helper each call
 * `capabilityOn()` before doing the paid / outside thing. Turning a switch off makes the feature say so
 * in plain words; it never silently returns nothing.
 *
 * A failed read of the row falls back to the DEFAULTS (logged): an unreadable setting must not
 * switch off features the owner never turned off, nor switch on the browser helper.
 */

export const CAPABILITIES = ['web_search', 'voice', 'connectors', 'artifacts', 'sharing', 'browser_helper', 'errands'] as const
export type Capability = (typeof CAPABILITIES)[number]

export const CAPABILITY_DEFAULTS: Record<Capability, boolean> = {
  web_search: true, voice: true, connectors: true, artifacts: true, sharing: true, browser_helper: false, errands: false,
}

export const CAPABILITY_LABEL: Record<Capability, { title: string; detail: string }> = {
  web_search: { title: 'Web search', detail: 'Aria may look things up on the web (competitor prices, rules, suppliers). Each search costs a little.' },
  voice: { title: 'Premium voice', detail: 'Aria’s voice service for talking and read-aloud. When off, nothing is sent to a voice service — your phone’s own built-in voice is used instead.' },
  connectors: { title: 'Connected services', detail: 'Aria may use Gmail, Calendar, Xero and other services you connected. Anything that sends still asks you first.' },
  artifacts: { title: 'Documents & files', detail: 'Aria may make PDFs, slides, spreadsheets and charts for you.' },
  sharing: { title: 'Share links', detail: 'You can make links that let your accountant or partner view a thread or document.' },
  browser_helper: { title: 'Supplier website helper', detail: 'Aria may fill a supplier website’s cart from an order you approved, then stop before checkout for you to finish. Off until you turn it on.' },
  errands: { title: 'Errands on the web', detail: 'Aria may use websites for you from your phone: find, compare and fill in bookings and forms. It never pays, confirms, signs in or types a card or password; it stops there for you. Off until you turn it on.' },
}

export const ROLES = ['owner', 'manager', 'staff'] as const
export type Role = (typeof ROLES)[number]
export type Depth = 'quick' | 'think'
export const DEPTH_DEFAULTS: Record<Role, Depth> = { owner: 'quick', manager: 'quick', staff: 'quick' }

export const ROW_TYPE = 'owner_capabilities'

export interface CapabilitySettings {
  capabilities: Record<Capability, boolean>
  default_depth: Record<Role, Depth>
  /** FEAT-186 (P5) — the owner's own daily limit on Aria's AI cost, in US cents. Null = only the plan's limit. */
  daily_cap_cents: number | null
  /** false → the stored row could not be read and these are the defaults. */
  readable: boolean
}

export function isCapability(v: unknown): v is Capability {
  return typeof v === 'string' && (CAPABILITIES as readonly string[]).includes(v)
}

/** US$0.10 to US$50. Anything else is no cap at all rather than a guess. Pure. */
export const MIN_CAP_CENTS = 10
export const MAX_CAP_CENTS = 5000
export function validCap(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= MIN_CAP_CENTS && v <= MAX_CAP_CENTS ? v : null
}

/** Pure: stored config → settings. Unknown keys and non-boolean values are ignored (default used). */
export function normaliseCapabilityConfig(config: unknown): Omit<CapabilitySettings, 'readable'> {
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>
  const caps = (c.capabilities && typeof c.capabilities === 'object' ? c.capabilities : {}) as Record<string, unknown>
  const depth = (c.default_depth && typeof c.default_depth === 'object' ? c.default_depth : {}) as Record<string, unknown>
  const capabilities = { ...CAPABILITY_DEFAULTS }
  for (const k of CAPABILITIES) if (typeof caps[k] === 'boolean') capabilities[k] = caps[k] as boolean
  const default_depth = { ...DEPTH_DEFAULTS }
  for (const r of ROLES) if (depth[r] === 'quick' || depth[r] === 'think') default_depth[r] = depth[r] as Depth
  return { capabilities, default_depth, daily_cap_cents: validCap(c.daily_cap_cents) }
}

type Db = typeof supabaseAdmin

export async function readCapabilitySettings(businessId: string, db: Db = supabaseAdmin): Promise<CapabilitySettings> {
  const { data, error } = await db.from('agent_settings').select('config')
    .eq('business_id', businessId).eq('agent_type', ROW_TYPE).limit(1).maybeSingle()
  if (error) {
    console.error('[capabilities] read failed — using defaults:', error.message)
    return { ...normaliseCapabilityConfig(null), readable: false }
  }
  return { ...normaliseCapabilityConfig((data as { config?: unknown } | null)?.config), readable: true }
}

/** The one question every gate asks. */
export async function capabilityOn(businessId: string, cap: Capability, db: Db = supabaseAdmin): Promise<boolean> {
  return (await readCapabilitySettings(businessId, db)).capabilities[cap]
}

/** Plain words a gated feature returns. Names where to turn it back on. */
export function capabilityOffText(cap: Capability): string {
  return CAPABILITY_LABEL[cap].title + ' is turned off for this business (Settings › Aria capabilities). '
    + 'The owner can turn it back on there.'
}

export async function saveCapabilitySettings(
  businessId: string,
  patch: { capabilities?: Partial<Record<Capability, boolean>>; default_depth?: Partial<Record<Role, Depth>>; daily_cap_cents?: number | null },
  db: Db = supabaseAdmin,
): Promise<CapabilitySettings> {
  const current = await readCapabilitySettings(businessId, db)
  // Never write over a row we could not read: the patch would reset the switches it did not name.
  if (!current.readable) throw new Error('capability settings unreadable; nothing changed')
  const next = normaliseCapabilityConfig({
    capabilities: { ...current.capabilities, ...(patch.capabilities ?? {}) },
    default_depth: { ...current.default_depth, ...(patch.default_depth ?? {}) },
    daily_cap_cents: patch.daily_cap_cents !== undefined ? patch.daily_cap_cents : current.daily_cap_cents,
  })
  const { error } = await db.from('agent_settings').upsert(
    { business_id: businessId, agent_type: ROW_TYPE, enabled: false, config: next, updated_at: new Date().toISOString() },
    { onConflict: 'business_id,agent_type' },
  )
  if (error) throw new Error('capability settings save failed: ' + error.message)
  return { ...next, readable: true }
}

/**
 * The gate's form: never throws. A thrown client/import error is logged and treated as the DEFAULT
 * for that capability (on for what worked before, off for the browser helper).
 */
export async function capabilityAllowed(businessId: string, cap: Capability, db?: Db): Promise<boolean> {
  try {
    return await capabilityOn(businessId, cap, db)
  } catch (e) {
    console.error('[capabilities] gate check failed — default for ' + cap + ':', (e as Error).message)
    return CAPABILITY_DEFAULTS[cap]
  }
}
