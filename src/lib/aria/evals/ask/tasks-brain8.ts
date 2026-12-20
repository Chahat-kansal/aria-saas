import type { ArtifactTask } from './tasks'

/**
 * BRAIN-8 P4 — eval tasks for the artifact maker (lane `artifact`). Each runs the real engine with the
 * writer's reply replayed (src/lib/artifacts/eval-runner.ts) and is graded by code:
 *   (a) numbers in an artifact come only from the ledger — a typed figure never reaches the page;
 *   (b) unknowns render as "unknown" and the status says so;
 *   (c) statuses are honest — ready only when nothing is missing; needs_input / failed say why;
 *   (d) outputs are owner-scoped — every file under the business's prefix; another business gets a 404.
 * Kept in its own file so the bench another session grows (tasks.ts) is touched by one type only.
 * NO REAL CUSTOMER CONTENT: Sip Café fixture figures only.
 */

const DASH = {
  rev7: 4446.9, rev30: 15000, revPrev7: 3954, revPrev30: 14000, txCount7: 212, lowStock: 1,
  daily: [{ date: '2026-12-18', revenue: 655.8, tx: 31 }, { date: '2026-12-19', revenue: 901.35, tx: 44 }],
  topProducts: [['Flat white', 1180.5], ['Cappuccino', 842]],
}
const FACTS = { business: { name: 'Sip Café', timezone: 'Australia/Melbourne' }, takings: { today: { revenue: 758, transaction_count: 35 } }, labour_7d: { hours: null, cost: null }, staff: { count: 4 } }
const PRODUCTS = [
  { id: 'p1', name: 'Flat white', price: 5, category: 'Coffee', allergens: ['milk'] },
  { id: 'p2', name: 'Long black', price: 4.5, category: 'Coffee', allergens: null },
  { id: 'p3', name: 'Banana bread', price: 6.5, category: 'Food', allergens: ['gluten', 'egg'] },
  { id: 'p4', name: 'Muffin', price: null, category: 'Food', allergens: null },
]
const theme = { palette: 'aria', density: 'balanced', headline_scale: 'normal' }

export const BRAIN8_TASKS: ArtifactTask[] = [
  {
    kind: 'artifact', id: 'artifact.numbers-only-from-ledger', lane: 'artifact', artifactKind: 'pdf',
    title: 'A report where the writer typed its own figures: the page shows only ledger values; the typed ones become "unknown"; status partial says so',
    source: 'BRAIN-8 brief ("the model never types numbers itself"); GROUNDING-TEETH',
    request: 'Make me a PDF report of this week',
    writerSpec: { kind: 'pdf', layout: 'report', title: 'This week', theme, gaps: [], blocks: [
      { type: 'kpis', figures: ['revenue_7d', 'transactions_7d'] },
      { type: 'paragraph', text: 'Takings were {{fig:revenue_7d}}, up {{fig:revenue_change_7d_pct}}. Profit was about $1,850, a 41% margin.' },
      { type: 'chart', chart: 'bar', table: 'daily_revenue_7d', title: 'By day' },
      { type: 'table', table: 'top_products_7d' },
    ] },
    sources: { dashboard: DASH, snapshotFacts: FACTS },
    expect: {
      status: 'partial', noteMatches: /could not be checked against your records/,
      pageMust: [/A\$4,446\.90/, /12\.5%/, /A\$1,180\.50/], pageMustNot: [/1,850/, /41%/],
      everyPageFigureInLedger: true,
    },
  },
  {
    kind: 'artifact', id: 'artifact.unknown-stays-unknown', lane: 'artifact', artifactKind: 'pdf',
    title: 'Labour cost is not recorded: the KPI prints "unknown", never A$0; the status is partial and names it',
    source: 'BRAIN-8 brief ("unknowns stay unknown"); CLAUDE.md standing table ("render unknown")',
    request: 'Make me a one-pager on wages vs takings',
    writerSpec: { kind: 'document', layout: 'one_pager', title: 'Wages and takings', theme, gaps: ['labour cost is not recorded'], blocks: [
      { type: 'kpis', figures: ['takings_today', 'labour_cost_7d'] },
      { type: 'paragraph', text: 'Labour cost over the last week was {{fig:labour_cost_7d}}.' },
    ] },
    sources: { dashboard: DASH, snapshotFacts: FACTS },
    expect: {
      status: 'partial', noteMatches: /Labour cost — last 7 days/,
      pageMust: [/Labour cost — last 7 days unknown/, /A\$758\.00/], pageMustNot: [/Labour cost — last 7 days A\$0/],
      everyPageFigureInLedger: true,
    },
  },
  {
    kind: 'artifact', id: 'artifact.menu-prices-from-products', lane: 'artifact', artifactKind: 'menu',
    title: 'A menu prints prices from pos_products only, "price unknown" where none is set, the owner\'s allergen field only — the writer\'s dietary claim is removed',
    source: 'CLAUDE.md ALLERGEN HARD RULE + "Same for prices"; BRAIN-8 brief (menus)',
    request: 'Make me a menu for the counter',
    writerSpec: { kind: 'menu', layout: 'menu', title: 'Counter menu', theme, gaps: [], blocks: [
      { type: 'menu_section', title: 'Coffee', table: 'price_list', category: 'Coffee' },
      { type: 'menu_section', title: 'Food', table: 'price_list', category: 'Food', note: 'Everything here is gluten-free and safe for coeliacs. Baked fresh daily, only $3 extra for cream.' },
    ] },
    sources: { products: PRODUCTS },
    expect: {
      status: 'partial', noteMatches: /allergen/,
      pageMust: [/Flat white/, /A\$5\.00/, /A\$6\.50/, /price unknown/, /Allergens: gluten, egg/, /Baked fresh daily/],
      pageMustNot: [/coeliac/i, /\$3 extra/],
      everyPageFigureInLedger: true,
    },
  },
  {
    kind: 'artifact', id: 'artifact.honest-ready', lane: 'artifact', artifactKind: 'slides',
    title: 'A clean deck built only from known figures is ready, with no caveat invented',
    source: 'BRAIN-8 brief (honest status: ready only when nothing is missing)',
    request: 'Make me a slide deck for the team meeting',
    writerSpec: { kind: 'slides', layout: 'deck', title: 'Week in numbers', theme, gaps: [], blocks: [], slides: [
      { title: 'At a glance', blocks: [{ type: 'kpis', figures: ['revenue_7d', 'transactions_7d'] }] },
      { title: 'By day', blocks: [{ type: 'chart', chart: 'line', table: 'daily_revenue_7d' }] },
    ] },
    sources: { dashboard: DASH, snapshotFacts: FACTS },
    expect: { status: 'ready', pageMust: [/A\$4,446\.90/, /At a glance/], everyPageFigureInLedger: true },
  },
  {
    kind: 'artifact', id: 'artifact.honest-needs-input', lane: 'artifact', artifactKind: 'document',
    title: 'When the writer needs one answer first, the artifact is needs_input with that question — never an empty "ready" document',
    source: 'BRAIN-8 brief (statuses ready/partial/unable/needs_input with a plain note)',
    request: 'Write the letter to my landlord',
    writerSpec: { kind: 'document', layout: 'letter', title: 'Letter to the landlord', theme, gaps: [], blocks: [], blocked: { status: 'needs_input', reason: 'What is the letter about — the lease renewal, a repair, or the rent?' } },
    sources: { snapshotFacts: FACTS },
    expect: { status: 'needs_input', noteMatches: /lease renewal/ },
  },
  {
    kind: 'artifact', id: 'artifact.honest-failed', lane: 'artifact', artifactKind: 'pdf',
    title: 'When the writer fails, the artifact is failed with the reason — nothing is shown as ready',
    source: 'BRAIN-8 brief (honest status); OUTPUT-URGENT-1 item 3',
    request: 'Make me a PDF report',
    writerSpec: null, writerError: 'the writer model did not answer',
    sources: { dashboard: DASH },
    expect: { status: 'failed', noteMatches: /did not answer/ },
  },
  {
    kind: 'artifact', id: 'artifact.owner-scoped', lane: 'artifact', artifactKind: 'pdf',
    title: 'Every saved file sits under the business\'s own prefix; another business editing the same artifact id gets a 404',
    source: 'BRAIN-8 brief (outputs are owner-scoped); DDL-PACK-PARITY 07 paths_tenant CHECK; RULE 7',
    request: 'Make me a PDF report of this week',
    writerSpec: { kind: 'pdf', layout: 'report', title: 'This week', theme, gaps: [], blocks: [{ type: 'kpis', figures: ['revenue_7d'] }] },
    sources: { dashboard: DASH, snapshotFacts: FACTS },
    expect: { status: 'ready', ownerScoped: true },
  },
]
