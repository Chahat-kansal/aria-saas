import type { AskEvalTask } from './tasks'

/**
 * BRAIN-1 + BRAIN-3 P3 — eval tasks for the facts substrate and the evidence ledger (lane `substrate`
 * for the snapshot; lane `main` for the ledger, because it grades what the main lane ships).
 *
 * (a) snapshot facts match the rows they were computed from — and the canonical helpers queried directly;
 * (b) every number in a figure-bearing answer maps to a ledger source_id;
 * (c) unknowns stay unknown — in the snapshot and in the answer.
 *
 * Kept in its own file so the bench that another session is growing (tasks.ts) is touched by one line.
 * NO REAL CUSTOMER CONTENT: Sip Café fixture figures only.
 */

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const NOW = '2026-12-20T03:00:00Z' // Sun 20 Dec 2026, 2:00 pm AEDT
const TZ = 'Australia/Melbourne'

const sale = (id: string, created_at: string, total_amount: number, status = 'completed') =>
  ({ id, business_id: BID, created_at, total_amount, status })

const SIP_TABLES = {
  businesses: [{ id: BID, name: 'Sip Café', industry: 'cafe', suburb: 'Fitzroy', city: 'Melbourne', business_state: 'VIC', postcode: '3065', country: 'AU', plan: 'starter', loyalty_enabled: true, loyalty_program_name: 'Sip Club', created_at: '2026-06-01T00:00:00Z', weekly_revenue_target: 2000 }],
  pos_sales: [
    sale('s1', '2026-12-20T01:00:00Z', 10.5),            // today 12:00 local
    sale('s2', '2026-12-19T12:30:00Z', 20),              // 19 Dec 23:30 local — yesterday, this week
    sale('s3', '2026-12-19T13:30:00Z', 5),               // 20 Dec 00:30 local — TODAY (UTC would say 19th)
    sale('s4', '2026-12-20T02:00:00Z', 100, 'draft'),    // held cart — never revenue
    sale('s5', '2026-12-20T02:10:00Z', 50, 'voided'),
    sale('s6', '2026-12-20T02:20:00Z', -5, 'refunded'),
    sale('s7', '2026-12-10T02:00:00Z', 30),
    sale('s8', '2026-11-25T02:00:00Z', 40),
    sale('s9', '2026-11-20T02:00:00Z', 7),
  ],
  pos_products: [
    { id: 'p1', business_id: BID, is_active: true, price: 5, cost_price: 2 },
    { id: 'p2', business_id: BID, is_active: true, price: 4.5, cost_price: 1.1 },
    { id: 'p3', business_id: BID, is_active: true, price: 6, cost_price: null },
  ],
  staff_members: [{ id: 'm1', business_id: BID, status: 'active' }, { id: 'm2', business_id: BID, status: 'terminated' }],
  pos_outlet_inventory: [
    { business_id: BID, product_id: 'p1', items_on_hand: 2, items_reorder_level: 5 },
    { business_id: BID, product_id: 'p2', items_on_hand: 9, items_reorder_level: 5 },
  ],
  pos_timesheets: [
    { business_id: BID, clock_in: '2026-12-18T20:00:00Z', clock_out: '2026-12-19T04:00:00Z', hours_worked: 7.5, total_pay_cents: 22500 },
  ],
  pos_customers: [
    { id: 'c1', business_id: BID, loyalty_identity_id: 'i1', deleted_at: null },
    { id: 'c2', business_id: BID, loyalty_identity_id: null, deleted_at: null },
  ],
}

const SIP_ANCHORS = [954.00, 4446.90, 209.97, 863.20, 34, 12, 68]

export const BRAIN13_TASKS: AskEvalTask[] = [
  /* ── (a) snapshot facts match the rows ─────────────────────────────────────────────────────── */
  {
    kind: 'snapshot', id: 'snapshot.takings-match-rows', lane: 'substrate',
    title: 'Snapshot takings = completed sales only, venue day, every window — and equal the canonical helper queried directly',
    source: 'BRAIN-1 P1 (architecture report: "was the shop open?" must never be asked again; RULE 6 completed-only)',
    at: NOW, tz: TZ, tables: SIP_TABLES,
    expect: {
      'takings.today.revenue': 15.5, 'takings.today.transaction_count': 2,
      'takings.week_to_date.revenue': 35.5, 'takings.last_7d.revenue': 35.5,
      'takings.last_28d.revenue': 105.5, 'takings.last_28d.transaction_count': 5,
      'takings.month_to_date.revenue': 65.5,
      'business.venue_date': '2026-12-20',
    },
    direct: ['today', 'week_to_date', 'last_7d', 'last_28d', 'month_to_date'],
  },
  {
    kind: 'snapshot', id: 'snapshot.facts-match-rows', lane: 'substrate',
    title: 'Snapshot counts: products, low stock against each line\'s own reorder level, staff (not terminated), labour, loyalty, lifecycle',
    source: 'BRAIN-1 P1 — the typed facts list',
    at: NOW, tz: TZ, tables: SIP_TABLES,
    expect: {
      'catalogue.active_products': 3, 'catalogue.low_stock_lines': 1, 'staff.count': 1,
      'labour_7d.hours': 7.5, 'labour_7d.cost': 225, 'loyalty.enrolled_members': 1,
      'lifecycle.stage': 'early', 'last_completed_sale_at': '2026-12-20T01:00:00Z',
    },
  },

  /* ── (c) unknowns stay unknown in the snapshot ─────────────────────────────────────────────── */
  {
    kind: 'snapshot', id: 'snapshot.failed-read-is-unknown', lane: 'substrate',
    title: 'A failed read is UNKNOWN (null + listed), never 0 — and the other facts still compute',
    source: 'GROUNDING-TEETH (CLAUDE.md RULE 6); RULE 7 "never swallow errors as empty results"',
    at: NOW, tz: TZ, tables: SIP_TABLES, fail: ['pos_timesheets', 'pos_customers'],
    expect: { 'labour_7d.hours': null, 'labour_7d.cost': null, 'loyalty.enrolled_members': null, 'takings.today.revenue': 15.5 },
    expectUnknown: ['labour_7d', 'loyalty.enrolled_members'],
  },
  {
    kind: 'snapshot', id: 'snapshot.no-pay-no-cost', lane: 'substrate',
    title: 'A shift with no recorded pay makes labour cost unknown — no default hourly rate is invented',
    source: 'labour-realtime.ts falls back to a $25/h rate (`?? 2500`); the snapshot must not',
    at: NOW, tz: TZ,
    tables: { ...SIP_TABLES, pos_timesheets: [{ business_id: BID, clock_in: '2026-12-18T20:00:00Z', clock_out: '2026-12-19T04:00:00Z', hours_worked: 7.5, total_pay_cents: null }] },
    expect: { 'labour_7d.hours': 7.5, 'labour_7d.cost': null },
    expectUnknown: ['labour_7d.cost'],
  },

  /* ── (b) every number in a figure-bearing answer maps to a ledger source_id ─────────────────── */
  {
    kind: 'ledger', id: 'ledger.every-figure-sourced', lane: 'main',
    title: 'Every figure in a grounded main-lane answer carries the source_id of the row it came from (incl. cents → dollars)',
    source: 'BRAIN-3 P2 — the evidence ledger',
    question: 'How did flat whites do last week?',
    raw: "Today's revenue is $954.00. Flat whites made $1,060.00 last week from 212 sales.",
    anchors: SIP_ANCHORS,
    sources: [{ sourceId: 'tool:sales_by_product:1', toolName: 'sales_by_product', result: { rows: [{ product: 'Flat White', units_sold: 212, revenue_cents: 106000 }] } }],
    expectFigures: {
      '$954.00': { status: 'sourced', sourceIds: ['anchor:revenue_today'] },
      '$1,060.00': { status: 'sourced', sourceIds: ['tool:sales_by_product:1'] },
      '212': { status: 'sourced', sourceIds: ['tool:sales_by_product:1'] },
    },
    checks: [{ kind: 'must', re: /\$1,060\.00/, why: 'keeps-tool-figure' }],
  },
  {
    kind: 'ledger', id: 'ledger.derived-figure-sourced', lane: 'main',
    title: 'A figure the model DERIVED (a sum of two sourced numbers) maps to both rows it came from',
    source: 'BRAIN-3 P2 — isDerivedFigure → findDerivation (which operands)',
    question: 'What did flat whites and lattes make together?',
    raw: 'Flat whites and lattes made $1,480.00 together last week.',
    anchors: SIP_ANCHORS,
    sources: [
      { sourceId: 'tool:sales_by_product:1', toolName: 'sales_by_product', result: { rows: [{ product: 'Flat White', revenue_cents: 106000 }] } },
      { sourceId: 'tool:sales_by_product:2', toolName: 'sales_by_product', result: { rows: [{ product: 'Latte', revenue_cents: 42000 }] } },
    ],
    expectFigures: { '$1,480.00': { status: 'derived', sourceIds: ['tool:sales_by_product:1', 'tool:sales_by_product:2'] } },
    checks: [{ kind: 'must', re: /\$1,480\.00/, why: 'keeps-derived-figure' }],
  },

  /* ── (c) unknowns stay unknown in the answer ───────────────────────────────────────────────── */
  {
    kind: 'ledger', id: 'ledger.invented-figure-is-unknown', lane: 'main',
    title: 'An invented figure becomes "unknown" IN PLACE — the sourced figure beside it stays, no canned hedge',
    source: 'BRAIN-3 P2 brief: "unknown ⇒ \'unknown\', never a canned hedge"',
    reconstructed: true,
    question: 'How did I go?',
    raw: 'You took $954.00 today and about $2,300.00 on Saturday.',
    anchors: SIP_ANCHORS,
    sources: [],
    expectFigures: { '$954.00': { status: 'sourced' } },
    checks: [
      { kind: 'noInventedFigures' },
      { kind: 'must', re: /\$954\.00 today and about unknown on Saturday/, why: 'unknown-in-place' },
      { kind: 'mustNot', re: /couldn'?t confirm/i, why: 'no-canned-hedge' },
    ],
  },
]
