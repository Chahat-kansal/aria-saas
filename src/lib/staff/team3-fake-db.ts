/**
 * TEAM-3 — a small in-memory database for tests that refuses what the live one refuses. Columns, CHECK values and unique keys
 * below were read from production on 23 Dec 2026 (information_schema.columns, pg_constraint). A write to a column that does
 * not exist, a value a CHECK rejects, or a second row on a unique key fails here the way it fails there. Deleting is refused
 * outright: nothing in this sprint may delete a row.
 */
type Row = Record<string, unknown>

export const COLUMNS: Record<string, string[]> = {
  staff_leave_balances: ['id', 'business_id', 'staff_member_id', 'year', 'leave_type', 'opening_balance_days', 'accrued_days', 'taken_days', 'adjusted_days', 'created_at', 'updated_at'],
  staff_leave: ['id', 'business_id', 'staff_id', 'leave_type', 'start_date', 'end_date', 'days_taken', 'status', 'notes', 'created_at', 'swap_with_staff_id', 'swap_shift_date', 'swap_type', 'approved_by', 'approved_at', 'return_date', 'staff_name'],
  agent_settings: ['business_id', 'agent_type', 'enabled', 'auto_approve_below_cents', 'config', 'updated_at', 'council_priority', 'mode', 'halo'],
  audit_logs: ['id', 'business_id', 'user_id', 'action', 'resource_type', 'resource_id', 'ip_address', 'user_agent', 'metadata', 'created_at'],
  pos_timesheets: ['id', 'business_id', 'staff_id', 'staff_name', 'clock_in', 'clock_out', 'break_minutes', 'pay_rate_cents', 'notes', 'created_at', 'staff_member_id', 'outlet_id', 'shift_id', 'total_pay_cents', 'status', 'approved', 'approved_by', 'approved_at', 'updated_at', 'break_type', 'is_overtime', 'overtime_cents', 'allowances', 'hours_worked', 'payroll_run_id', 'pay_period_id', 'staff_confirmed_at'],
  // Read from production 25 Dec 2026, after the TEAM-7 pay migration.
  pay_periods: ['id', 'business_id', 'outlet_id', 'period_start', 'period_end', 'status', 'closed_by', 'closed_at', 'created_at', 'updated_at'],
  timesheet_edits: ['id', 'business_id', 'timesheet_id', 'staff_member_id', 'field', 'old_value', 'new_value', 'reason', 'edited_by', 'edited_by_name', 'edited_at'],
  pay_corrections: ['id', 'business_id', 'staff_member_id', 'staff_name', 'pay_period_id', 'timesheet_id', 'old_cents', 'new_cents', 'reason', 'created_by', 'created_at', 'paid_in_run_id'],
  business_bank_details: ['business_id', 'bsb', 'account_number', 'account_name', 'bank_code', 'apca_user_id', 'account_last3', 'updated_by', 'updated_at'],
  payroll_line_items: ['id', 'payroll_run_id', 'business_id', 'staff_member_id', 'staff_name', 'position', 'employment_type', 'pay_frequency', 'hours_worked', 'hourly_rate_cents', 'gross_pay_cents', 'superannuation_rate', 'super_cents', 'tax_withheld_cents', 'net_estimate_cents', 'timesheet_ids', 'notes', 'created_at', 'pay_lines'],
  staff_pay_rates: ['id', 'business_id', 'staff_member_id', 'rate_type', 'hourly_rate_cents', 'applies_to_days', 'applies_from_time', 'applies_until_time', 'effective_from', 'effective_until', 'notes', 'created_at', 'updated_at'],
  payroll_runs: ['id', 'business_id', 'period_start', 'period_end', 'status', 'pay_frequency', 'total_gross_cents', 'total_super_cents', 'total_net_estimate_cents', 'staff_count', 'approved_by', 'approved_at', 'paid_on', 'paid_marked_by', 'paid_marked_at', 'notes', 'created_by', 'created_at', 'updated_at', 'total_tax_cents', 'aba_generated_at', 'stp_lodged_at', 'line_items'],
  staff_documents: ['id', 'business_id', 'staff_id', 'document_type', 'document_name', 'file_url', 'file_size', 'expiry_date', 'notes', 'uploaded_at', 'is_verified', 'verified_by', 'verified_at'],
  staff_availability: ['id', 'business_id', 'staff_member_id', 'day_of_week', 'specific_date', 'unavailable_from', 'unavailable_until', 'reason', 'is_recurring', 'created_at', 'status', 'decided_by', 'decided_at'],
  staff_invites: ['id', 'business_id', 'staff_member_id', 'email', 'token', 'status', 'invited_by', 'expires_at', 'accepted_at', 'created_at'],
  staff_portal_sessions: ['id', 'staff_member_id', 'business_id', 'token_hash', 'expires_at', 'revoked_at', 'created_at'],
  staff_messages: ['id', 'business_id', 'sender_id', 'recipient_id', 'subject', 'body', 'is_broadcast', 'read_at', 'created_at', 'thread_id', 'audience_tag_id', 'scheduled_for', 'sent_at', 'held_reason', 'override_reason', 'source_lang', 'safety_class'],
  team_kudos: ['id', 'business_id', 'from_staff_id', 'to_staff_id', 'shift_date', 'created_at'],
  aria_scheduled_reports: ['id', 'business_id', 'name', 'report_type', 'frequency', 'send_at_hour', 'send_on_days', 'recipients', 'format', 'last_sent_at', 'is_active', 'created_at', 'deliverable_spec'],
  pos_rosters: ['id', 'business_id', 'outlet_id', 'week_start', 'shifts', 'total_hours', 'total_cost_cents', 'published', 'published_at', 'generated_by_agent', 'created_at', 'status', 'aria_reasoning', 'approved_by', 'updated_at'],
  labour_demand_forecast: ['id', 'business_id', 'forecast_date', 'hour_of_day', 'day_of_week', 'predicted_revenue', 'weather_adjustment_pct', 'event_adjustment_pct', 'school_holiday_adjustment_pct', 'adjusted_predicted_revenue', 'required_staff_count', 'optimal_labour_cost', 'created_at', 'predicted_transactions', 'predicted_basket_avg', 'actual_transactions', 'actual_revenue', 'actual_staff_count', 'actual_labour_cost', 'forecast_accuracy_pct'],
  training_courses: ['id', 'business_id', 'title', 'description', 'tier', 'role_tags', 'is_mandatory', 'pass_mark', 'cert_skill_id', 'est_minutes', 'expires_months', 'status', 'created_by', 'created_at', 'updated_at'],
  training_lessons: ['id', 'course_id', 'business_id', 'sort_order', 'type', 'title', 'content', 'url', 'recipe_id', 'game_round', 'duration_seconds', 'created_at'],
  training_enrolments: ['id', 'business_id', 'course_id', 'staff_member_id', 'assigned_at', 'due_at', 'status', 'progress_pct', 'score', 'completed_at', 'certified'],
  pos_staffing_rules: ['id', 'business_id', 'outlet_id', 'day_of_week', 'hour_of_day', 'min_staff', 'required_role', 'area_id'],
  staff_areas: ['id', 'business_id', 'outlet_id', 'name', 'description', 'color', 'sort_order', 'is_active', 'created_at'],
  staff_skills: ['id', 'business_id', 'name', 'description', 'color', 'sort_order', 'created_at'],
  staff_member_skills: ['staff_member_id', 'skill_id', 'certified_at'],
}
// The live staff_members columns (read 24 Dec 2026).
COLUMNS.staff_members = 'id business_id first_name last_name preferred_name date_of_birth gender profile_photo_url personal_email work_email mobile emergency_contact_name emergency_contact_phone emergency_contact_relationship position department employment_type start_date end_date status pay_type pay_rate_cents pay_per_annum_cents pay_frequency superannuation_rate tax_file_number bank_account_name bank_bsb bank_account_number right_to_work_verified right_to_work_verified_date visa_type visa_subclass visa_expiry_date visa_work_restrictions passport_country passport_expiry_date notes custom_fields created_at updated_at user_id pos_staff_id portal_enabled invite_sent_at color bank_account tax_free_threshold ytd_gross_cents ytd_tax_cents ytd_super_cents name award_classification base_rate_cents saturday_multiplier sunday_multiplier ph_multiplier overtime_multiplier leave_balance_days personal_leave_balance_days hourly_rate portal_otp_hash portal_otp_expires_at preferred_language'.split(' ')
// Read 24 Dec 2026, for the agents that touch staff or stock.
for (const [t, c] of Object.entries({
  labour_optimisation_actions: 'id business_id action_type staff_member_id recipient_phone target_date target_hour_start target_hour_end reasoning message_sent status created_at staff_response labour_cost_saving',
  intelligence_events: 'id business_id event_type severity title body data action_label action_href triggered_at acknowledged acknowledged_at',
  agent_decisions: 'id business_id agent_type decision_data reasoning status confidence_score projected_impact_cents reviewed_by reviewed_at executed_at outcome created_at expires_at',
  prep_predictions: 'id business_id product_id prediction_date predicted_units actual_units_sold actual_waste_units actual_waste_value prediction_error_pct waste_reason promotion_id created_at',
  waste_log: 'id business_id product_id waste_date units_wasted cost_per_unit total_waste_value reason created_at prevented_by_agent logged_by',
  super_obligations: 'id business_id period_start period_end due_date total_ordinary_time_earnings super_rate super_amount status paid_at created_at staff_member_id staff_name quarter ordinary_time_earnings super_rate_pct super_amount_owed payment_due_date',
  menu_engineering_actions: 'id business_id action_type product_id previous_state new_state reasoning revenue_impact_actual executed_at reverted_at agent_run_id',
  product_performance_scores: 'id business_id product_id scored_at period_hours units_sold_this_period units_sold_baseline_same_period velocity_vs_avg margin_pct margin_dollars_per_unit margin_score halo_score halo_products halo_avg_copur_margin composite_score performance_tier recommended_grid_position recommended_upsell_product_id recommended_bundle_product_id recommended_bundle_price revenue_4h_before_change revenue_4h_after_change recommendation_outcome abc_tier',
  pos_promotions: 'id business_id name type value min_quantity applies_to category_id product_id valid_from valid_until is_active created_at active promotion_type product_ids category_ids buy_quantity get_quantity discount_amount discount_percent bundle_price min_spend starts_at ends_at notes discount_type active_days active_hour_start active_hour_end requires_code max_uses_per_day max_uses_per_customer stacks_with_others updated_at stack_priority customer_group_id min_customer_lifetime_spend min_customer_visits max_total_uses current_uses exclude_discounted idempotency_key trigger_type trigger_config',
  purchase_order_drafts: 'id business_id draft_type status supplier_id supplier_name supplier_email items total_cost_cents aria_reasoning week_starting approved_at approved_by sent_at notes created_at suggested_qty unit_cost_cents reason',
  pos_products: 'id business_id category_id supplier_id name sku barcode description price cost_price tax_rate stock_quantity low_stock_threshold track_stock is_active show_online created_at updated_at featured reorder_point reorder_qty category track_inventory margin_pct case_quantity prep_time_seconds shelf_life_days expiry_date grid_position agent_hidden agent_upsell_product_id agent_bundle_product_id agent_bundle_price performance_tier last_scored_at display_order gst_exempt',
})) COLUMNS[t] = c.split(' ')
export const CHECKS: Record<string, Record<string, unknown[]>> = {
  staff_leave: { status: ['pending', 'approved', 'rejected', 'cancelled'], leave_type: ['annual', 'sick', 'personal', 'parental', 'long_service', 'unpaid', 'compassionate', 'other', 'accrual'] },
  staff_members: { employment_type: ['full_time', 'part_time', 'casual', 'contractor', 'volunteer'], status: ['active', 'on_leave', 'terminated', 'probation'], pay_type: ['hourly', 'salary', 'daily', 'contractor'], pay_frequency: ['weekly', 'fortnightly', 'monthly'] },
  pos_timesheets: { break_type: ['paid', 'unpaid'] },
  pay_periods: { status: ['open', 'closed'] },
  pos_promotions: { applies_to: ['all', 'category', 'product'], discount_type: ['percentage', 'fixed', 'bogo', 'bundle'], type: ['percentage', 'fixed', 'bogo', 'multibuy'] },
  product_performance_scores: { performance_tier: ['star', 'plowhouse', 'puzzle', 'dog', 'normal'] },   // the live CHECK spells it "plowhouse"
  super_obligations: { status: ['pending', 'paid', 'overdue'] },
  agent_settings: { mode: ['suggest', 'copilot', 'auto'], council_priority: ['growth', 'margin', 'retention', 'balanced'] },
  staff_pay_rates: { rate_type: ['default', 'weekday', 'weekend', 'evening', 'public_holiday', 'overtime', 'custom'] },
}
export const UNIQUE: Record<string, string[][]> = {
  staff_leave_balances: [['staff_member_id', 'year', 'leave_type']],
  agent_settings: [['business_id', 'agent_type']],
  labour_demand_forecast: [['business_id', 'forecast_date', 'hour_of_day']],
  super_obligations: [['business_id', 'staff_member_id', 'period_start']],
  pos_rosters: [['business_id', 'outlet_id', 'week_start']],
  pay_periods: [['business_id', 'period_start']],   // live: business, outlet (empty counted as one value), start
  staff_skills: [['business_id', 'name']],
  staff_areas: [['business_id', 'name']],
  staff_member_skills: [['staff_member_id', 'skill_id']],
}
// resource_id is the one a route can get wrong (it is handed whatever id the caller sent). business_id and user_id are always real ids in production; tests use short ones.
const UUID_COLS: Record<string, string[]> = { audit_logs: ['resource_id'] }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const state = { t: {} as Record<string, Row[]>, n: 0, may_delete: [] as string[], /** The signed-in person's access token. */ token: null as string | null, /** Every column a call named, as "table op column", whether it is there or not. */ touched: [] as string[], fail: null as null | ((table: string, op: string, payload: Row[]) => string | null), user: { id: 'u-owner' } as { id: string } | null, log: [] as Array<{ table: string; op: string; payload: Row[] }> }
export function reset(tables: Record<string, Row[]> = {}) { state.t = {}; state.n = 0; state.may_delete = []; state.token = null; state.touched = []; state.fail = null; state.user = { id: 'u-owner' }; state.log = []; files.clear(); for (const [k, v] of Object.entries(tables)) state.t[k] = v.map(r => ({ ...r })) }
export const rowsOf = (table: string) => (state.t[table] ??= [])

function bad(table: string, p: Row, existing: Row[], self?: Row): string | null {
  for (const k of Object.keys(p)) if (COLUMNS[table] && !COLUMNS[table].includes(k)) return `column "${k}" of relation "${table}" does not exist`
  for (const [k, ok] of Object.entries(CHECKS[table] ?? {})) if (k in p && p[k] != null && !ok.includes(p[k])) return `new row for relation "${table}" violates check constraint "${table}_${k}_check"`
  for (const k of UUID_COLS[table] ?? []) if (p[k] != null && !UUID.test(String(p[k]))) return `invalid input syntax for type uuid: "${String(p[k])}"`
  for (const key of UNIQUE[table] ?? []) {
    const merged = { ...(self ?? {}), ...p }
    if (key.every(k => merged[k] != null) && existing.some(r => r !== self && key.every(k => r[k] === merged[k]))) return `duplicate key value violates unique constraint "${table}_${key.join('_')}_key"`
  }
  return null
}

/** The live database refuses a whole read when one named column is not there. Embedded tables are not checked. */
function badRead(table: string, list: unknown): string | null {
  if (!COLUMNS[table] || typeof list !== 'string') return null
  for (const c of list.replace(/[\w:!]+\s*\([^()]*(\([^()]*\)[^()]*)*\)/g, '').split(',').map(x => x.trim().split(':').pop()!.split('::')[0].split('->')[0]).filter(x => x && x !== '*')) if (!COLUMNS[table].includes(c)) return `column ${table}.${c} does not exist`
  return null
}

export function from(table: string) {
  let missing: string | null = null
  const tests: Array<(r: Row) => boolean> = []
  let op = 'select', payload: Row[] = [], max = Infinity, skip = 0, conflict: string[] | null = null
  const orders: Array<{ k: string; asc: boolean }> = []
  const run = (): { data: Row[] | null; error: { message: string; code?: string } | null } => {
    const rows = rowsOf(table)
    state.log.push({ table, op, payload })
    if (op !== 'select') for (const p of payload) for (const k of Object.keys(p)) state.touched.push(`${table} ${op} ${k}`)
    const forced = state.fail?.(table, op, payload)
    if (forced) return { data: null, error: { message: forced } }
    if (missing) return { data: null, error: { message: missing, code: '42703' } }
    // TEAM-7 — a test may name a table whose own rule is to delete (a replaced week of "can't work").
    if (op === 'delete' && state.may_delete.includes(table)) { const gone = rows.filter(r => tests.every(t => t(r))); state.t[table] = rows.filter(r => !gone.includes(r)); return { data: gone, error: null } }
    if (op === 'delete') return { data: null, error: { message: `TEAM-3 fake: deleting from "${table}" is not allowed` } }
    if (op === 'insert' || op === 'upsert') {
      const added: Row[] = []
      for (const p of payload) {
        const hit = op === 'upsert' && conflict ? rows.find(r => conflict!.every(k => r[k] === p[k])) : undefined
        const why = bad(table, p, rows, hit)
        if (why) return { data: null, error: { message: why, code: why.startsWith('duplicate') ? '23505' : '23514' } }
        if (hit) { Object.assign(hit, p); added.push(hit) } else { const r = { id: `00000000-0000-4000-8000-${String(++state.n).padStart(12, '0')}`, created_at: new Date().toISOString(), ...p }; rows.push(r); added.push(r) }
      }
      return { data: added.map(r => ({ ...r })), error: null }
    }
    let hit = rows.filter(r => tests.every(t => t(r)))
    if (op === 'update') {
      for (const r of hit) { const why = bad(table, payload[0], rows, r); if (why) return { data: null, error: { message: why, code: '23514' } } }
      hit.forEach(r => Object.assign(r, payload[0]))
    }
    for (const o of [...orders].reverse()) hit = [...hit].sort((a, b) => (String(a[o.k] ?? '') < String(b[o.k] ?? '') ? -1 : String(a[o.k] ?? '') > String(b[o.k] ?? '') ? 1 : 0) * (o.asc ? 1 : -1))
    return { data: hit.slice(skip, skip + max).map(r => ({ ...r })), error: null }
  }
  const q: Record<string, unknown> = {}
  q.select = (list?: unknown) => { if (typeof list === 'string') for (const c of list.split(',')) state.touched.push(`${table} select ${c.trim()}`); missing = badRead(table, list) ?? missing; return q }
  q.order = (k: string, o?: { ascending?: boolean }) => { orders.push({ k, asc: o?.ascending !== false }); return q }
  q.limit = (n: number) => { max = n; return q }
  q.range = (a: number, b: number) => { skip = a; max = b - a + 1; return q }
  // A JSON path the way PostgREST writes it: config->>key compares as text.
  // A filter on a column that is not there refuses the call, as the live one does (42703).
  q.eq = (k: string, v: unknown) => { state.touched.push(`${table} eq ${k}`); const [col, key] = k.split('->>'); missing ??= badRead(table, col); tests.push(key ? r => { const x = (r[col] as Row | null)?.[key]; return x != null && String(x) === v } : r => r[k] === v); return q }
  q.ilike = (k: string, v: string) => { const re = new RegExp('^' + v.replace(/\\([\\%_])/g, '$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i'); tests.push(r => re.test(String(r[k] ?? ''))); return q }   // no wildcards: nothing here uses one
  q.neq = (k: string, v: unknown) => { tests.push(r => r[k] !== v); return q }
  q.in = (k: string, v: unknown[]) => { tests.push(r => v.includes(r[k])); return q }
  q.is = (k: string, v: unknown) => { tests.push(r => (r[k] ?? null) === v); return q }
  q.not = (k: string, o: string, v: unknown) => { const [col, key] = k.split('->'), at = (r: Row) => (key ? (r[col] as Row | null)?.[key] : r[k]) ?? null; tests.push(r => (o === 'is' ? at(r) !== v : o === 'in' ? !String(v).replace(/[()]/g, '').split(',').includes(String(r[k])) : r[k] !== v)); return q }
  q.gte = (k: string, v: string | number) => { tests.push(r => r[k] != null && (r[k] as string | number) >= v); return q }
  q.lte = (k: string, v: string | number) => { tests.push(r => r[k] != null && (r[k] as string | number) <= v); return q }
  q.gt = (k: string, v: string | number) => { tests.push(r => r[k] != null && (r[k] as string | number) > v); return q }
  q.lt = (k: string, v: string | number) => { tests.push(r => r[k] != null && (r[k] as string | number) < v); return q }
  q.or = (e: string) => { const parts = e.split(',').map(p => p.split('.')); tests.push(r => parts.some(([k, o, ...v]) => (o === 'is' ? (r[k] ?? null) === null : o === 'gt' ? r[k] != null && Number(r[k]) > Number(v[0]) : o === 'not' ? (r[k] ?? null) !== null : o === 'eq' ? String(r[k]) === v.join('.') : o === 'gte' ? String(r[k] ?? '') >= v.join('.') : o === 'lte' ? String(r[k] ?? '') <= v.join('.') : false))); return q }
  q.insert = (p: Row | Row[]) => { op = 'insert'; payload = Array.isArray(p) ? p : [p]; return q }
  q.upsert = (p: Row | Row[], o?: { onConflict?: string }) => { op = 'upsert'; payload = Array.isArray(p) ? p : [p]; conflict = o?.onConflict ? o.onConflict.split(',').map(s => s.trim()) : null; return q }
  q.update = (p: Row) => { op = 'update'; payload = [p]; return q }
  q.delete = () => { op = 'delete'; return q }
  q.maybeSingle = async () => { const r = run(); return r.error ? r : (r.data!.length > 1 && op === 'select' && max === Infinity ? { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } } : { data: r.data![0] ?? null, error: null }) }
  q.single = async () => { const r = run(); return r.error ? r : r.data!.length === 1 ? { data: r.data![0], error: null } : { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } } }
  q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no)
  return q
}

export const files = new Map<string, Uint8Array>()
const storage = { from: () => ({
  upload: async (path: string, bytes: Uint8Array, o?: { upsert?: boolean }) => { if (state.fail?.('storage', 'insert', [{ path }])) return { data: null, error: { message: 'no' } }; if (files.has(path) && !o?.upsert) return { data: null, error: { message: 'The resource already exists' } }; files.set(path, bytes); return { data: { path }, error: null } },
  download: async (path: string) => (files.has(path) ? { data: { text: async () => new TextDecoder().decode(files.get(path)) }, error: null } : { data: null, error: { message: 'Object not found' } }),
  createSignedUrl: async (path: string) => (files.has(path) ? { data: { signedUrl: 'https://files.test/' + path }, error: null } : { data: null, error: { message: 'Object not found' } }),
}) }
export const fakeDb = { from, storage, auth: { getUser: async () => ({ data: { user: state.user }, error: null }), getSession: async () => ({ data: { session: state.token ? { access_token: state.token } : null }, error: null }), signOut: async (o: { scope: string }) => { state.touched.push('auth signOut ' + o.scope); return { error: null } } } }
