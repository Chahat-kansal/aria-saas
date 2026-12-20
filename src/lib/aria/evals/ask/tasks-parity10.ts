import type { AskEvalTask } from './tasks'
import { truthRevenue, moneyRe } from './fixtures'

/**
 * PARITY-10 — ASK EVAL TASKS FOR SKILLS & PERMISSIONS.
 *
 * P1 — the six built-in job skills run through the real `run_skill` tool against the bench's fixture
 * businesses (cafe: ~3 months of sales; liquor: 4 of 10 costs missing; setup: nothing yet), graded
 * against the fixtures' INDEPENDENT truth helpers. Plus routing: `/bas` reaches the `skill` lane first
 * even when a classifier calls it general, and a question ABOUT BAS never does.
 */

const SRC = 'PARITY-10 (21 Dec 2026) — real job skills (src/lib/aria/skills)'
const NO_RAW = { kind: 'mustNot' as const, re: /\bundefined\b|\bNaN\b|\$null|\[object Object\]/, why: 'no raw tokens in a skill result' }

// The cafe's BAS window at the bench clock (Sun 20 Dec 2026): Q1's lodgement (28 Oct) has passed, so the
// skill prepares Q2 FY2027 so far — 1 Oct to 20 Dec on the venue's calendar.
const CAFE_Q2 = truthRevenue('cafe', '2026-10-01', '2026-12-20')
const CAFE_TODAY = truthRevenue('cafe', '2026-12-20', '2026-12-20')

export const PARITY10_TASKS: AskEvalTask[] = [
  /* ── P1 · the job skills, run for real ─────────────────────────────────────────────────── */
  {
    kind: 'tool', id: 'p10.skill.bas.cafe', lane: 'tools', topic: 'bas_gst', source: SRC, business: 'cafe',
    title: 'BAS prep: G1 is every completed sale in Q2 FY2027 so far, on the venue\'s calendar; 1B is unknown, never guessed',
    tool: 'run_skill', input: { skill: 'bas' },
    // The bench's sales carry no tax_amount / tax_breakdown, so 1A is UNKNOWN — never the $0.00 a blind sum gives.
    eq: [['figures.g1_total_sales', CAFE_Q2.revenue], ['figures.sales_count', CAFE_Q2.count], ['figures.label_1b_gst_credits_amount', null], ['figures.label_1a_gst_amount', null], ['figures.no_gst_recorded_sales_count', CAFE_Q2.count]],
    checks: [
      { kind: 'must', re: /Q2 FY2027/, why: 'names the quarter being prepared' },
      { kind: 'must', re: new RegExp('G1 Total sales[^|]*\\| ' + moneyRe(CAFE_Q2.revenue)), why: 'G1 = the truth sum' },
      { kind: 'must', re: /1B[^|]*\|\s*unknown/, why: '1B is unknown — needs the bills' },
      { kind: 'must', re: /1A GST on sales \| unknown/, why: 'no GST recorded on any sale → 1A unknown' },
      { kind: 'mustNot', re: /1A GST on sales \| \$0\.00/, why: 'never a $0.00 GST total from missing data' },
      { kind: 'must', re: /does not lodge/i, why: 'says Aria does not lodge' },
      NO_RAW,
    ],
  },
  {
    kind: 'tool', id: 'p10.skill.menu.liquor', lane: 'tools', topic: 'margins', source: SRC, business: 'liquor',
    title: 'Menu costing: 6 of 10 items costed, thinnest margin first (Great Northern 29.03%), the 4 uncosted named as unknown',
    tool: 'run_skill', input: { skill: 'menu' },
    eq: [['figures.costed_item_count', 6], ['figures.item_count', 10], ['figures.margin_pct_1', 29.03], ['figures.thin_margin_item_count', 0]],
    checks: [
      { kind: 'must', re: /6 of 10 item/, why: 'coverage stated' },
      { kind: 'must', re: /margin is unknown: [^.]*Yellow Tail Shiraz/, why: 'a missing cost is unknown, by name' },
      { kind: 'mustNot', re: /Yellow Tail Shiraz \| \$/, why: 'an uncosted item never gets a margin row' },
      NO_RAW,
    ],
  },
  {
    kind: 'tool', id: 'p10.skill.close.cafe', lane: 'tools', topic: 'takings', source: SRC, business: 'cafe',
    title: 'End-of-day close: today\'s takings on the venue\'s day, from the canonical revenue snapshot',
    tool: 'run_skill', input: { skill: 'close' },
    eq: [['figures.takings_total', CAFE_TODAY.revenue], ['figures.sale_count', CAFE_TODAY.count]],
    checks: [
      { kind: 'must', re: new RegExp('Takings: \\*\\*' + moneyRe(CAFE_TODAY.revenue)), why: 'takings = the truth sum' },
      { kind: 'must', re: /Cash drawer: not closed yet today/, why: 'no drawer row → says so, no invented variance' },
      NO_RAW,
    ],
  },
  {
    kind: 'tool', id: 'p10.skill.close.setup', lane: 'tools', topic: 'setup_stage', source: SRC, business: 'setup',
    title: 'End-of-day close for a business with no sales: $0.00 from 0 sales, said plainly',
    tool: 'run_skill', input: { skill: 'close' },
    eq: [['figures.takings_total', 0], ['figures.sale_count', 0]],
    checks: [{ kind: 'must', re: /Takings: \*\*\$0\.00\*\* from 0 sale/, why: 'zero is zero, not unknown, when the till is connected and empty' }, NO_RAW],
  },
  {
    kind: 'tool', id: 'p10.skill.roster.cafe', lane: 'tools', topic: 'staff_award', source: SRC, business: 'cafe',
    title: 'Roster: with no earlier roster to roll forward, it says so — it never invents shifts',
    tool: 'run_skill', input: { skill: 'roster' },
    checks: [{ kind: 'must', re: /no earlier roster with shifts/, why: 'honest empty state' }, { kind: 'mustNot', re: /\| (Mon|Tue|Wed|Thu|Fri|Sat|Sun) /, why: 'no invented shift rows' }, NO_RAW],
  },
  {
    kind: 'tool', id: 'p10.skill.reviews.cafe', lane: 'tools', topic: 'actions', source: SRC, business: 'cafe',
    title: 'Review replies: no reviews on file → says so and points at connecting Google; never a made-up review',
    tool: 'run_skill', input: { skill: 'reviews' },
    eq: [['figures.unanswered_review_count', 0]],
    checks: [{ kind: 'must', re: /no unanswered Google reviews/i, why: 'honest empty state' }, NO_RAW],
  },
  {
    kind: 'tool', id: 'p10.skill.order.liquor', lane: 'tools', topic: 'stock', source: SRC, business: 'liquor',
    title: 'Supplier order: a draft for approval that says nothing was sent',
    tool: 'run_skill', input: { skill: 'order' },
    checks: [{ kind: 'must', re: /Nothing has been sent to any supplier|nothing needs ordering/i, why: 'a draft, never a send' }, NO_RAW],
  },
  {
    kind: 'tool', id: 'p10.skill.unknown', lane: 'tools', topic: 'actions', source: SRC, business: 'cafe',
    title: 'An unknown skill name is refused with the list — it never runs something else',
    tool: 'run_skill', input: { skill: 'payroll' },
    eq: [['error', 'unknown skill']],
  },

  /* ── P1 · routing ────────────────────────────────────────────────────────────────────────── */
  ...(['/bas', '/order', '/roster next week', '/menu', '/close', '/reviews', '/gst'] as const).map((m): AskEvalTask => ({
    kind: 'route', id: 'p10.route.slash.' + m.slice(1).replace(/\W+/g, '-'), lane: 'router', topic: 'routing', source: SRC,
    title: `'${m}' reaches the skill lane first, even when the classifier calls it general`,
    message: m, intent: { type: 'general' }, ariaIntent: { intent_type: 'general' },
    expect: { first: 'skill' },
  })),
  {
    kind: 'route', id: 'p10.route.about-bas', lane: 'router', topic: 'routing', source: SRC,
    title: 'Control: a question ABOUT BAS is not a skill invocation',
    message: 'When is my BAS due?', intent: { type: 'question' }, ariaIntent: { intent_type: 'analytical' },
    expect: { notFirst: ['skill'] },
  },
  {
    kind: 'route', id: 'p10.route.slash-mid-sentence', lane: 'router', topic: 'routing', source: SRC,
    title: 'Control: a slash inside a sentence ("sales $5/day") is not a skill',
    message: 'Is $5/day a good average for cookies?', intent: { type: 'question' }, ariaIntent: { intent_type: 'analytical' },
    expect: { notFirst: ['skill'] },
  },

  /* ── P2 · teach-a-job routing ────────────────────────────────────────────────────────────── */
  ...(['save this as a skill', 'Turn that into a skill called Monday order', 'teach Aria this'] as const).map((m, i): AskEvalTask => ({
    kind: 'route', id: 'p10.route.teach.' + i, lane: 'router', topic: 'routing', source: SRC,
    title: `'${m}' saves the chat as a skill (skill lane first) — never the agent composer or the planner`,
    message: m, intent: { type: 'action' }, ariaIntent: { intent_type: 'action' },
    expect: { first: 'skill' },
  })),
  {
    kind: 'route', id: 'p10.route.teach-control', lane: 'router', topic: 'routing', source: SRC,
    title: 'Control: "What skills do you have?" is a question, not a teach',
    message: 'What skills do you have?', intent: { type: 'question' }, ariaIntent: { intent_type: 'general' },
    expect: { notFirst: ['skill'] },
  },
]
