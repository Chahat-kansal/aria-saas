import type { AskEvalTask } from './tasks'

/**
 * OTHER-AI-45 — rivals' mechanics rebuilt on the ledger (docs/aria/OTHER-AI-45.md). Each phase adds its tasks here.
 *   P1 · Money found never credits Aria without a holdout; walk-in regulars come from the POS.
 *   P2 · A watcher said in chat ("when oat milk drops below par, tell me") is made, a question is not.
 *   P3 · The floating Ask on a record's page attaches that record (by id, re-read server-side); other pages attach nothing.
 *   P4 · "Hire a closer" makes a named role (a job skill on the venue's clock); a question about closers does not.
 *   P5 · A goal's progress is measured from the ledger or is unknown; a campaign draft exists only for a measured gap.
 *   P6 · Aria speaks first on the shift clock — and stays quiet during service.
 */
const SRC = 'OTHER-AI-45 (21 Dec 2026) — founder: "best features of other AIs, never copy — anchor on the venue ledger"'

const compute = (id: string, title: string, input: Record<string, unknown>, eq: Array<[string, unknown]>): AskEvalTask =>
  ({ kind: 'compute', id: 'otherai.' + id, lane: 'facts', topic: 'actions', title, source: SRC, subject: 'otherai', input, eq }) as AskEvalTask

const route = (id: string, title: string, message: string, expect: Record<string, unknown>): AskEvalTask =>
  ({ kind: 'route', id: 'otherai.route.' + id, lane: 'router', topic: 'routing', source: SRC, title, message, intent: { type: 'question' }, ariaIntent: { intent_type: 'metric_query' }, expect }) as AskEvalTask

export const OTHERAI_TASKS: AskEvalTask[] = [
  /* ── P1 ── */
  route('saved', '"How much has Aria saved me this month?" runs Money found (skill lane, $0), not a model guess', 'How much has Aria saved me this month?', { first: 'skill' }),
  route('regulars', '"Who usually comes in on Fridays?" runs the walk-in regulars brief (skill lane)', 'Who usually comes in on Fridays?', { first: 'skill' }),
  route('regulars-control', 'CONTROL — "Which regulars stopped coming in?" is a lapsed-customer question, not the brief', 'Which regulars stopped coming in?', { notFirst: ['skill'] }),
  compute('money.no-holdout', 'MONEY FOUND — a "worked" verdict is still not credited as saved by Aria (no holdout → unknown)',
    { check: 'money_found', since: '2026-12-01', outcomes: [{ category: 'sales', recommendation_detail: 'Promo', baseline_metric_cents: 100000, outcome_30d_cents: 150000, outcome_verdict: 'worked', outcome_checked_at: '2026-12-10T00:00:00Z' }] },
    [['saved', null], ['checked', 1]]),
  compute('money.roster-unknown', 'MONEY FOUND — a roster edit with no price is unknown, never $0',
    { check: 'money_found', since: '2026-12-01', edits: [{ created_at: '2026-12-05T00:00:00Z', before_cents: null, after_cents: 1000, week_start: '2026-12-08' }] },
    [['roster_change', null], ['roster_unknown', 1]]),
  compute('regulars.venue-day', 'REGULARS — 9am Friday Melbourne (22:00Z Thursday) counts as a Friday visit',
    { check: 'regulars', weekday: 5, today: '2026-12-25', names: { c1: 'Jess' },
      sales: [{ id: 'a', customer_id: 'c1', created_at: '2026-12-10T22:00:00Z' }, { id: 'b', customer_id: 'c1', created_at: '2026-12-17T22:00:00Z' }],
      items: [{ sale_id: 'a', product_name: 'Flat white', quantity: 1 }] },
    [['names', 'Jess'], ['first_usual', 'Flat white']]),
  /* ── P2 ── */
  route('watch', '"When oat milk drops below par, tell me" makes a watcher (background_task lane), it is not answered now', 'When oat milk drops below par, tell me', { first: 'background_task' }),
  route('watch-voids', '"Text me if voids go over 5 today" makes a void watcher', 'Text me if voids go over 5 today', { first: 'background_task' }),
  route('watch-control', 'CONTROL — "Is oat milk below par?" is a question, never a watcher', 'Is oat milk below par?', { notFirst: ['background_task'] }),
  compute('watch.parse-par', 'WATCHER — "below par" means the product\'s own par, not a made-up number',
    { check: 'watch', message: 'Let me know when almond milk falls below par' }, [['kind', 'stock_below'], ['term', 'almond milk'], ['threshold', 'par']]),
  compute('watch.no-par-unknown', 'WATCHER — a product with no par set is UNKNOWN, never reported as low',
    { check: 'below_par', stock: 2, reorder_point: null, low_stock_threshold: null }, [['below', null]]),
  /* ── P3 ── */
  compute('anywhere.staff-page', 'ASK ANYWHERE — asking from a staff member\'s own page attaches that staff member (id only)',
    { check: 'page_record', route: '/dashboard/staff/0b8c1f3e-1d2a-4c5b-9e7f-112233445566' }, [['mentions', 'staff:0b8c1f3e-1d2a-4c5b-9e7f-112233445566']]),
  compute('anywhere.customers-not-mapped', 'ASK ANYWHERE — a /dashboard/customers page is NOT attached (that page reads `customers`, a mention reads `pos_customers`)',
    { check: 'page_record', route: '/dashboard/customers/0b8c1f3e-1d2a-4c5b-9e7f-112233445566' }, [['mentions', '']]),
  /* ── P4 ── */
  route('role', '"Hire a closer" makes a named role (background_task lane), not a chat answer', 'Hire a closer', { first: 'background_task' }),
  route('role-agent', '"Set up a buyer agent at 6am" is the Buyer role, not the free-text agent composer', 'Set up a buyer agent at 6am', { first: 'background_task' }),
  route('role-control', 'CONTROL — "Make the closer shift shorter" is about a shift, never a hire', 'Make the closer shift shorter', { notFirst: ['background_task'] }),
  compute('role.closer-time', 'ROLE — "hire a closer at 10pm" keeps the close skill and moves only the hour',
    { check: 'role', message: 'Hire a closer at 10pm' }, [['role', 'closer'], ['skill', 'close'], ['schedule', 'daily_22:00']]),
  /* ── P5 ── */
  compute('goal.measured', 'GOAL — $21,000 of a $30,000 December target: 70%, $9,000 to go, 10 days left (from the ledger)',
    { check: 'goal', metric: 'revenue', target: 30000, value: 21000, today: '2026-12-21', start: '2026-12-01', end: '2026-12-31' },
    [['share', 0.7], ['gap', 9000], ['days_left', 10]]),
  compute('goal.unknown-profit', 'GOAL — a gross-profit target is UNKNOWN (costs are placeholders), and no campaign is drafted for it',
    { check: 'goal', metric: 'gross_profit_pct', target: 65, value: null, today: '2026-12-21', start: '2026-12-01', end: '2026-12-31' },
    [['line_unknown', true], ['drafted', false]]),
  /* ── P6 ── */
  compute('opener.service-quiet', 'SPEAKS FIRST — at 12:30 (service) with stock low but nothing to decide, Aria says nothing',
    { check: 'opener', minutes: 750, low_stock: 4, decisions: 0 }, [['action', null]]),
  compute('opener.preopen-order', 'SPEAKS FIRST — at 7am with 4 items below par, the one tap drafts the order (/order)',
    { check: 'opener', minutes: 420, low_stock: 4, decisions: 0 }, [['action', '/order']]),
]
