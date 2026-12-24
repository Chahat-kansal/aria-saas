/**
 * PARITY-10 P4 — PER-TOOL PERMISSIONS FOR ARIA'S OWN TOOLS, AND STAFF ROLE GATES.
 *
 * Every tool Aria can call in a chat has a state the owner chooses:
 *   read   — use it freely (Aria reads; nothing leaves Aria and nothing changes)
 *   ask    — ask me each time (the tool does not run; Aria asks first)
 *   never  — never use it (the tool does not run; Aria says it is switched off)
 *
 * THE CEILING (G4 TRUST-LADDER): a tool that SENDS, SPENDS or CHANGES a price can never be set to `read`.
 * Those are `ask` or `never`, and even at `ask` they still stop at the existing confirm gate in main.ts.
 * Writes always stay proposals.
 *
 * THE DEFAULTS ARE TODAY'S BEHAVIOUR. With no row for a tool, nothing changes from before this sprint:
 * read tools run, the three gated tools ask. A change only happens when the owner changes a setting.
 *
 * SHARED ENTRY POINT: `getToolPermission(businessId, toolName)` — the connectors sprint (PARITY-11) can call
 * it for its own tool names without touching this file's catalogue; an unknown tool defaults to `ask`.
 *
 * STORAGE: `aria_tool_permissions` (docs/aria/ddl-pack/14_parity10_tool_permissions.sql) is NOT applied yet.
 * Until it is, reads return the defaults with `stored: false` and saving says it is not switched on.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ROLE_PERMISSION_DEFAULTS, resolveRolePermissions, type PermissionFlag } from '@/lib/pos/check-permission'

export type ToolMode = 'read' | 'ask' | 'never'
export type ToolRisk = 'read' | 'external' | 'make' | 'personal' | 'write' | 'send' | 'money'

export interface ToolSpec {
  name: string
  label: string
  /** What the tool does to the world — decides the ceiling. */
  risk: ToolRisk
  /** The POS role permission a staff member needs before Aria uses this tool for them. */
  roleFlag: PermissionFlag | null
  defaultMode: ToolMode
}

const T = (name: string, label: string, risk: ToolRisk, roleFlag: PermissionFlag | null, defaultMode: ToolMode = 'read'): ToolSpec => ({ name, label, risk, roleFlag, defaultMode })

/** Aria's own chat tools (src/lib/aria-tools.ts ARIA_POS_TOOLS). Every one is listed — a test keeps it total. */
export const TOOL_CATALOGUE: readonly ToolSpec[] = [
  T('query_sales', 'Read your sales', 'read', 'can_view_reports'),
  T('get_sales_list', 'Open single sales and their items', 'read', 'can_view_reports'),
  T('get_summary', 'Read a sales summary', 'read', 'can_view_reports'),
  T('get_top', 'Rank products, customers and staff', 'read', 'can_view_reports'),
  T('compare_periods', 'Compare two periods', 'read', 'can_view_reports'),
  T('get_hourly_sales', 'Read sales by hour', 'read', 'can_view_reports'),
  T('get_product_sales_detail', 'Read one product\'s sales', 'read', 'can_view_reports'),
  T('query_business_data', 'Read business records', 'read', 'can_view_reports'),
  T('get_profit_leaks', 'Read profit leaks', 'read', 'can_view_reports'),
  T('query_inventory', 'Read stock levels', 'read', null),
  T('query_online_orders', 'Read online orders', 'read', null),
  T('query_bookings', 'Read bookings', 'read', null),
  T('query_calendar', 'Read your calendar and hours', 'read', null),
  T('get_business_profile', 'Read your business profile', 'read', null),
  T('get_reviews', 'Read your reviews', 'read', null),
  T('query_customers', 'Read customer records', 'personal', 'can_view_customer_contact'),
  T('get_cashier_performance', 'Read each cashier\'s sales', 'personal', 'can_view_other_cashier_sales'),
  T('query_bank_balance', 'Read your bank balance', 'personal', 'can_access_cash_management'),
  T('web_search', 'Search the web', 'external', null),
  T('fetch_url', 'Open a web page', 'external', null),
  T('generate_chart', 'Draw a chart', 'make', null),
  T('generate_report', 'Make a report', 'make', 'can_view_reports'),
  T('build_spreadsheet', 'Build a spreadsheet with formulas', 'make', 'can_view_reports'),
  T('generate_pdf', 'Make a PDF', 'make', null),
  T('generate_image', 'Make an image', 'make', null),
  T('run_calculation', 'Do a calculation', 'make', null),
  T('counterfactual_simulate', 'Run a what-if', 'make', 'can_view_reports'),
  T('suggest_promotion', 'Suggest a promotion', 'make', null),
  T('run_skill', 'Run a job skill (drafts and proposals only)', 'make', null),
  // Today this saves the expense straight from a photographed receipt. Its default stays as it is (RULE 0:
  // observable behaviour unchanged); the owner can now set it to ask or never.
  T('save_extracted_receipt', 'Save a receipt as an expense', 'write', 'can_access_cash_management', 'read'),
  T('update_product_price', 'Change a price', 'money', 'can_override_price', 'ask'),
  T('send_email_now', 'Send an email', 'send', 'can_manage_customers', 'ask'),
  T('send_sms_now', 'Send a text message', 'send', 'can_send_sms', 'ask'),
]

const BY_NAME = new Map(TOOL_CATALOGUE.map(t => [t.name, t]))

/** The states a tool may be set to. Send / money tools never reach `read`. */
export function allowedModes(toolName: string): ToolMode[] {
  const t = BY_NAME.get(toolName)
  if (!t) return ['ask', 'never']
  return t.risk === 'send' || t.risk === 'money' ? ['ask', 'never'] : ['read', 'ask', 'never']
}

export function defaultMode(toolName: string): ToolMode {
  return BY_NAME.get(toolName)?.defaultMode ?? 'ask'
}

/** A stored mode, clamped to the ceiling — a row that says `read` for a send tool reads as `ask`. */
export function clampMode(toolName: string, mode: unknown): ToolMode {
  const m: ToolMode = mode === 'read' || mode === 'ask' || mode === 'never' ? mode : defaultMode(toolName)
  return allowedModes(toolName).includes(m) ? m : 'ask'
}

export interface ToolPermission { tool: string; mode: ToolMode; source: 'default' | 'owner' }
export interface ToolPermissionSet { modes: Map<string, ToolMode>; stored: boolean }

/** Postgres 42P01 / PostgREST PGRST205: the table is not there (DDL 14 not applied). Anything else is an error. */
export function isMissingTable(err: { code?: string; message?: string } | null | undefined): boolean {
  return !!err && (err.code === '42P01' || err.code === 'PGRST205' || /relation .*aria_tool_permissions.* does not exist|Could not find the table/i.test(err.message ?? ''))
}

/** Every stored setting for the business. `stored: false` = the table is not applied yet (defaults apply). */
export async function loadToolPermissions(businessId: string): Promise<ToolPermissionSet> {
  const { data, error } = await supabaseAdmin.from('aria_tool_permissions').select('tool_name, mode').eq('business_id', businessId).limit(200)
  if (error) {
    if (isMissingTable(error)) return { modes: new Map(), stored: false }
    throw new Error('aria_tool_permissions read failed: ' + error.message)
  }
  return { modes: new Map(((data ?? []) as Array<{ tool_name: string; mode: string }>).map(r => [r.tool_name, clampMode(r.tool_name, r.mode)])), stored: true }
}

export function permissionFrom(set: ToolPermissionSet, toolName: string): ToolPermission {
  const owned = set.modes.get(toolName)
  return owned ? { tool: toolName, mode: owned, source: 'owner' } : { tool: toolName, mode: defaultMode(toolName), source: 'default' }
}

/** THE SHARED ENTRY POINT. One read; callers checking many tools should use loadToolPermissions once. */
export async function getToolPermission(businessId: string, toolName: string): Promise<ToolPermission> {
  return permissionFrom(await loadToolPermissions(businessId), toolName)
}

export async function setToolPermission(businessId: string, userId: string, toolName: string, mode: ToolMode): Promise<{ ok: true; mode: ToolMode } | { ok: false; status: 400 | 503; reason: string }> {
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(toolName)) return { ok: false, status: 400, reason: 'Unknown tool' }
  if (!allowedModes(toolName).includes(mode)) return { ok: false, status: 400, reason: 'A tool that sends, spends or changes a price can only be "Ask me" or "Never".' }
  const { error } = await supabaseAdmin.from('aria_tool_permissions').upsert(
    { business_id: businessId, tool_name: toolName, mode, updated_by: userId, updated_at: new Date().toISOString() },
    { onConflict: 'business_id,tool_name' },
  )
  if (error) {
    if (isMissingTable(error)) return { ok: false, status: 503, reason: 'Saving tool settings is not switched on yet — Aria is using the defaults shown.' }
    throw new Error('aria_tool_permissions write failed: ' + error.message)
  }
  return { ok: true, mode }
}

/**
 * What the tool loop does with a tool call, given the owner's setting. `null` = run it. Otherwise the
 * not-executed result the model is shown (it then tells the owner / asks).
 */
export function gateToolCall(p: ToolPermission, label: string): Record<string, unknown> | null {
  if (p.mode === 'never') return { not_executed: true, blocked_by_owner_setting: true, tool: p.tool, message: `The owner has switched off "${label}" for Aria. Do not use it; say it is switched off on Aria's toolkit page if it matters.` }
  if (p.mode === 'ask' && p.source === 'owner') return { not_executed: true, requires_confirmation: true, tool: p.tool, message: `The owner asked to be asked before Aria uses "${label}". Ask them, in one line, whether to go ahead — do not use it this turn.` }
  return null
}

export function toolLabel(toolName: string): string {
  return BY_NAME.get(toolName)?.label ?? toolName.replace(/_/g, ' ')
}

/* ── staff role gates ─────────────────────────────────────────────────────────────────────── */

export type AskerRole = 'owner' | string

/** Who is asking: the business owner, or a POS user's role. null = no link to this business. */
export async function askerRole(businessId: string, userId: string): Promise<AskerRole | null> {
  const { data: owned, error } = await supabaseAdmin.from('businesses').select('id').eq('id', businessId).eq('user_id', userId).maybeSingle()
  if (error) throw new Error('businesses read failed: ' + error.message)
  if (owned) return 'owner'
  const { data: pu, error: puErr } = await supabaseAdmin.from('pos_users').select('role')
    .eq('business_id', businessId).or(`user_id.eq.${userId},auth_user_id.eq.${userId}`).limit(1).maybeSingle()
  if (puErr) throw new Error('pos_users read failed: ' + puErr.message)
  return (pu as { role?: string } | null)?.role ?? null
}

/** May this role have Aria use this tool / skill flag for them? The owner always may. Custom roles honoured. */
export async function roleAllows(businessId: string, role: AskerRole | null, flag: PermissionFlag | null): Promise<boolean> {
  if (role === 'owner') return true
  if (!role) return false
  if (!flag) return true
  const perms = await resolveRolePermissions(role, businessId, supabaseAdmin)
  return perms[flag] === true
}

/** The role matrix the toolkit page shows: built-in role defaults (custom roles are honoured at run time). */
export function defaultRoleMatrix(flags: readonly PermissionFlag[]): Record<string, Record<string, boolean>> {
  const roles = Object.keys(ROLE_PERMISSION_DEFAULTS)
  return Object.fromEntries(roles.map(r => [r, Object.fromEntries(flags.map(f => [f, r === 'owner' || (ROLE_PERMISSION_DEFAULTS[r] as Record<string, unknown>)[f] === true]))]))
}

/**
 * One turn's gate for Aria's own tools: the owner's settings and the asker's role, each read ONCE (lazily, on
 * the first tool call) and reused for the rest of the turn. A failed read is logged and the turn runs on the
 * defaults — exactly the behaviour before this sprint — never a silent widening: defaults are today's rules.
 * Tools outside TOOL_CATALOGUE (connector tools, web tools added elsewhere) pass straight through.
 */
export function makeTurnToolGate(businessId: string, userId: string | null): (toolName: string) => Promise<Record<string, unknown> | null> {
  let setP: Promise<ToolPermissionSet> | null = null
  let roleP: Promise<AskerRole | null> | null = null
  return async (toolName: string) => {
    const spec = BY_NAME.get(toolName)
    if (!spec) return null
    let set: ToolPermissionSet = { modes: new Map(), stored: false }
    try { set = await (setP ??= loadToolPermissions(businessId)) } catch (e) { console.error('[aria/permissions] settings read failed — defaults this turn:', (e as Error).message) }
    const blocked = gateToolCall(permissionFrom(set, toolName), spec.label)
    if (blocked) return blocked
    if (spec.roleFlag && userId) {
      try {
        const role = await (roleP ??= askerRole(businessId, userId))
        // Only a STAFF role narrows. null = no POS-user link: Ask resolves the owner's business server-side
        // (withBusinessContext), so a null here is an owner-side or system turn, not a staff member.
        if (role && role !== 'owner' && !(await roleAllows(businessId, role, spec.roleFlag))) {
          return { not_executed: true, blocked_by_role: true, tool: toolName, message: `This person's role can't have Aria "${spec.label}". Say so plainly; the owner can change it under Staff → POS users.` }
        }
      } catch (e) { console.error('[aria/permissions] role read failed — tool not used this turn:', (e as Error).message); return { not_executed: true, tool: toolName, message: 'Could not check this person\'s role just now, so the tool was not used.' } }
    }
    return null
  }
}
