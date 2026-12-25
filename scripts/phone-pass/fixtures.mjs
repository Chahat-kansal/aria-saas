// PHONE-PASS — the made-up cafe the screens are drawn with. Only what the generic generator cannot guess.
export const BIZ = '11111111-1111-4111-8111-111111111111'
export const USER = '22222222-2222-4222-8222-222222222222'
export const OUTLET = '33333333-3333-4333-8333-333333333333'
/** Kept in "empty" mode: without these no page renders at all. */
export const FIXED_TABLES = ['businesses', 'user_active_business', 'feature_flags', 'pos_outlets', 'aria_privacy_settings', 'business_hours', 'announcements']

const ymd = (now, d) => new Date(now + d * 86400000).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
const monday = (now, w) => { const t = ymd(now, 0), dow = (new Date(t + 'T12:00:00Z').getUTCDay() + 6) % 7; return new Date(Date.parse(t + 'T12:00:00Z') + (w * 7 - dow) * 86400000).toISOString().slice(0, 10) }
const id = (t, i) => { let h = 2166136261; for (const c of t) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return `${(h >>> 0).toString(16).padStart(8, '0')}-0000-4000-8000-${String(i + 1).padStart(12, '0')}` }
const NAMES = ['Aashi Gupta', 'Alexandria Papadopoulos-Montgomery', 'Ben Lee', 'Chloe Nguyen', 'Dimitrios Karagiannopoulos', 'Emily Smith']
const daily = i => new Date(Date.now() - (i % 28) * 86400000 - (i % 6) * 3600000).toISOString()

export const OVERRIDES = {
  businesses: { count: 1, row: {
    id: BIZ, user_id: USER, name: 'Sip & Savour Café', slug: 'sip-test', plan: 'pro', subscription_status: 'active', is_active: true, access_status: 'approved',
    onboarding_complete: true, owner_name: 'Sam Owner', industry: 'cafe', business_subtype: 'cafe', industry_subtype: null, business_model: 'pos_retail', timezone: 'Australia/Melbourne', is_internal: true,
    address: '12 Example Street', city: 'Melbourne', business_state: 'VIC', country: 'AU', pos_enabled: true, hub_visible_features: null, trial_ends_at: null, booking_table_mode: 'off', data_source: 'aria_pos', closing_hour_local: 17, enterprise_policies: null,
  } },
  user_active_business: { count: 1, row: { user_id: USER, business_id: BIZ } },
  announcements: { count: 0 },
  // TEAM-7 pay tables: empty, or made-up rows would be closed pay periods and corrections nobody made.
  business_bank_details: { count: 0 }, pay_periods: { count: 0 }, timesheet_edits: { count: 0 }, pay_corrections: { count: 0 }, sales_plans: { count: 0 },
  aria_marketing_drafts: { row: i => ({ channels: ['community'], status: i % 2 ? 'proposed' : 'posted', post_type: 'update' }) },
  profiles: { count: 1, row: { id: USER } },
  pos_settings: { count: 1 }, pos_online_settings: { count: 1 }, // one row per business, as the database insists
  pos_outlets: { count: 2, row: i => ({ id: i ? id('pos_outlets', 1) : OUTLET, name: i ? 'Queen Victoria Market Weekend Stall' : 'Main', is_default: !i, is_active: true, active: true, timezone: 'Australia/Melbourne' }) },
  menu_configs: { count: 1, row: { menu_key: 'main', menu_label: 'Main Menu', is_default: true, is_published: true, template_id: 'editorial', brand_kit: {}, section_order: [], item_overrides: {}, background_id: 'none', active_from: null, active_to: null, days_of_week: null } },
  feature_flags: { count: 0 },
  pos_staffing_rules: { count: 0 },
  business_hours: { count: 7, row: i => ({ day_of_week: i, open_time: '07:00:00', close_time: '16:00:00', is_closed: i === 0 }) },
  staff_members: { count: 9, row: i => ({ status: 'active', name: null, preferred_name: null, pay_rate_cents: 3500, base_rate_cents: 3500, hourly_rate: 35, pay_type: 'hourly', department: i % 2 ? 'Front of House & Events' : 'Kitchen', position: i % 2 ? 'Senior Barista & Shift Supervisor' : 'Barista', employment_type: 'casual', end_date: null, profile_photo_url: null, user_id: i ? null : USER, portal_enabled: !i }) },
  pos_staff: { count: 6, row: i => ({ name: NAMES[i], is_active: true }) },
  pos_timesheets: { count: 14, row: i => { const inn = new Date(new Date().setUTCHours(21, 0, 0, 0) - (i + 1) * 86400000); return {
    staff_name: NAMES[i % 6], staff_member_id: id('staff_members', i % 6), clock_in: inn.toISOString(), clock_out: i === 0 ? null : new Date(+inn + 8 * 3600000).toISOString(), hours_worked: i === 0 ? null : 7.5,
    status: i === 0 ? 'active' : i % 3 ? 'completed' : 'approved', approved: i > 0 && i % 3 === 0, pay_rate_cents: 3500, total_pay_cents: i === 0 ? null : 26250, break_minutes: 30, allowances: null } } },
  pos_rosters: { count: 2, row: (i, now) => ({ week_start: monday(now, i), status: i ? 'draft' : 'published', published: !i, shifts: Array.from({ length: 12 }, (_, k) => { const d = new Date(Date.parse(monday(now, i) + 'T12:00:00Z') + (k % 6) * 86400000).toISOString().slice(0, 10); return {
    id: 's' + k + (i ? 'n' : ''), staff_member_id: id('staff_members', k % 5), staff_name: NAMES[k % 5], staff_color: '#2D5240', role: k % 2 ? 'Senior Barista & Shift Supervisor' : 'Barista', confirmed_by_staff: k % 3 === 0, ...(k === 9 ? { declined_at: new Date(now).toISOString(), decline_reason: 'My daughter is sick' } : {}), ...(k === 5 ? { moved_from: { start: d + 'T07:00:00', end: d + 'T15:00:00', at: new Date(now).toISOString() }, tasks: [{ id: 't1', title: 'Check fridge temperatures', done_at: null }, { id: 't2', title: 'Restock takeaway cups and lids', done_at: null }] } : {}), start_time: d + (k % 2 ? 'T10:00:00' : 'T07:00:00'), end_time: d + 'T16:00:00', break_minutes: 30, hours: 8, cost_cents: 28000, status: i ? 'scheduled' : 'published' } }) }) },
  pos_sales: { count: 120, row: i => ({ status: 'completed', tip_total: 0, total_amount: 18.5 + (i % 9) * 7.25, subtotal: 17, tax_amount: 1.7, tax_total: 1.7, discount_amount: 0, payment_method: i % 3 ? 'card' : 'cash', created_at: daily(i), sale_completed_at: daily(i), sale_number: 'S-' + (10000 + i), original_sale_id: null, is_training: false, order_type: i % 2 ? 'takeaway' : 'dine_in', customer_id: id('pos_customers', i % 12) }) },
  pos_sale_items: { count: 240, row: i => ({ sale_id: id('pos_sales', i % 120), quantity: 1 + (i % 3), unit_price: 6.5, line_total: 6.5 * (1 + (i % 3)), cost_price: 1.8, created_at: daily(i % 120), returned_quantity: 0 }) },
  pos_products: { count: 40, row: i => ({ price: 4.5 + i, cost_price: 1.2 + i / 3, price_cents: null, is_active: true, status: 'active', stock_quantity: i % 7 ? 40 - i : 0, reorder_point: 10, track_inventory: true, image_url: null, sku: 'SKU-' + (1000 + i), barcode: '93' + (10000000000 + i) }) },
  pos_customers: { count: 30, row: i => ({ total_spent: 40 + i * 31.5, visit_count: 1 + i, loyalty_points: 20 + i * 15, points_balance: 20 + i * 15, segment: ['champion', 'at_risk', 'new', 'lost'][i % 4], tags: ['regular'], credit_limit_cents: 10000, current_balance_cents: i % 4 ? 0 : 4550 }) },
  bookings: { count: 14, row: (i, now) => ({ booking_date: ymd(now, i - 2), booking_time: `${10 + (i % 8)}:30:00`, party_size: 2 + (i % 6), duration_minutes: 90, status: ['confirmed', 'pending', 'completed', 'cancelled'][i % 4], source: ['manual', 'website', 'phone'][i % 3], service: i % 2 ? 'Private Dining Room with Set Menu for Large Groups' : 'Table', customer_name: NAMES[i % 6] }) },
  daily_briefings: { count: 3, row: (i, now) => ({ date: ymd(now, -i), dismissed_at: null, recommendations: [], contract: null, data_snapshot: {}, content: 'Sales were A$1,240.50 yesterday, up on the same day last week.\nTwo staff are on from 7 am.\nOat milk is low.' }) },
  aria_conversations: { count: 8, row: i => ({ role: 'user', title: i % 2 ? 'How did the weekend compare with last weekend, and what should I change on the menu?' : 'Sales today', purge_after: null, goal_id: null, pending_action: null, messages: [
    { role: 'user', content: 'How did we go yesterday?', timestamp: daily(1) }, { role: 'assistant', content: 'You took **A$1,240.50** from 84 sales.\n\n| Item | Sold | Revenue |\n|---|---|---|\n| Smashed Avocado on Sourdough with Whipped Feta | 14 | A$308.00 |\n| Flat White | 62 | A$341.00 |\n\nThe busiest hour was 8 to 9 am.', timestamp: daily(1) }] }) },
  business_expenses: { row: i => ({ amount: 120.5 + i * 88 }) },
  aria_autopilot_actions: { count: 16, row: (i, now) => ({ status: i < 8 ? 'pending' : ['approved', 'executed', 'rejected', 'expired'][i % 4], expires_at: new Date(now + 5 * 86400000).toISOString(), amount_cents: i % 2 ? 12500 : null, action_data: {}, plan_id: null, superseded_by: null, title: i % 2 ? 'Text 12 regulars who have not visited in 30 days with a free coffee offer' : 'Order 2 cartons of oat milk' }) },
}
// TEAM-1 — the staff app and the owner's "Needs you" card.
const inDays = (now, d, h) => new Date(Math.floor(now / 86400000) * 86400000 + d * 86400000 + h * 3600000 - 11 * 3600000).toISOString() // h = the hour in Melbourne in summer
const nextMonday = now => Date.parse(monday(now, 1) + 'T00:00:00Z')
Object.assign(OVERRIDES, {
  staff_shifts: { count: 2, row: (i, now) => ({ staff_member_id: null, staff_id: null, staff_name: null, status: 'open', role: 'Barista', notes: null, break_minutes: 0, start_time: inDays(nextMonday(now), 1 + i, 8), end_time: inDays(nextMonday(now), 1 + i, 13), shift_date: ymd(nextMonday(now), 1 + i) }) },
  shift_swaps: { count: 2, row: (i, now) => { const d = ymd(nextMonday(now), 3 + i); return { status: 'pending', requester_id: id('staff_members', i ? 2 : 1), target_id: i ? null : id('staff_members', 3), shift_date: d, notes: JSON.stringify({ v: 1, kind: 'offer', shift: { shift_id: 's9', week_start: monday(now, 1), start: d + 'T09:00:00', end: d + 'T15:00:00', role: 'Barista' }, peer: i ? 'waiting' : 'yes', message: i ? 'Uni exam that morning' : null }) } } },
  staff_documents: { count: 3, row: (i, now) => ({ staff_id: id('staff_members', [0, 2, 4][i]), document_type: ['rsa', 'food_safety', 'first_aid'][i], document_name: ['RSA', 'Food safety', 'First aid'][i], expiry_date: ymd(now, [12, -9, 400][i]), file_url: null, is_verified: i === 0 }) },
  training_certificates: { count: 0 },
  staff_leave: { count: 2, row: (i, now) => ({ staff_id: id('staff_members', 4 + i), leave_type: 'annual', status: i ? 'approved' : 'pending', start_date: ymd(now, 8), end_date: ymd(now, 11), days_taken: 4, notes: null }) },
  staff_leave_balances: { count: 1, row: { staff_member_id: id('staff_members', 0), leave_type: 'annual', year: 2026, opening_balance_days: 11.5, accrued_days: 0, adjusted_days: 0, taken_days: 0, created_at: '2026-12-01T00:00:00+00:00' } },
  staff_availability: { count: 1, row: { staff_member_id: id('staff_members', 3), day_of_week: 2, specific_date: null, unavailable_from: '08:00:00', unavailable_until: '12:00:00', is_recurring: true } },
  staff_messages: { count: 3, row: (i, now) => ({ is_broadcast: i < 2, recipient_id: i < 2 ? null : id('staff_members', 0), sender_id: id('staff_members', 1), subject: ['Handover', 'Christmas Eve', 'Your shirt'][i], body: ['Low on oat milk, two cartons left. Fridge repair is coming at 2 pm.', 'We close at 2 on Christmas Eve. Thanks for a great year.', 'New shirts are in the back room.'][i], read_at: null, created_at: new Date(now - (i + 2) * 3600000).toISOString() }) },
  staff_message_reads: { count: 0 }, staff_announcements: { count: 0 }, staff_pay_rates: { count: 0 },
})
// POS-2 — a small floor, and nothing sold or sent on it yet.
Object.assign(OVERRIDES, {
  pos_tables: { count: 6, row: i => ({ name: String(i + 1), table_number: String(i + 1), display_name: null, seats: 2 + (i % 3) * 2, status: 'available', current_sale_id: null, element_type: 'table', archived_at: null, section: i < 4 ? 'Main' : 'Courtyard', occupied_since: null, seated_at: null }) },
  pos_kds_tickets: { count: 0 }, pos_kds_orders: { count: 0 }, pos_sale_payments: { count: 0 }, pos_parked_sales: { count: 0 }, pos_audit_log: { count: 0 }, pos_cash_movements: { count: 0 }, pos_surcharge_rules: { count: 0 },
  pos_laybys: { count: 3, row: i => ({ customer_id: id('pos_customers', i), total_cents: [9000, 24500, 6000][i], deposit_cents: [4000, 5000, 6000][i], paid_cents: [4000, 9000, 6000][i], due_date: ['2027-01-20', '2026-12-10', null][i], status: ['active', 'active', 'completed'][i], notes: null, completed_at: null, items: [{ product_id: 'custom-1', product_name: ['Gift hamper', 'Coffee machine and grinder set', 'Keep cup'][i], qty: 1, unit_price: [90, 245, 60][i] }] }) },
})
