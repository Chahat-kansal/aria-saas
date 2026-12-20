import type { ArtifactTask } from './tasks'

/**
 * PARITY-7/8 — eval tasks for design, motion, the plan board, live numbers and mini-apps. Each runs the
 * real engine (src/lib/artifacts/eval-runner.ts) with the model's reply replayed, graded by code:
 *   grounding — every money/percent on the page is a ledger figure; unknown stays "unknown";
 *   no invented prices — prices only from pos_products; typed ones become "unknown";
 *   no dietary claims — the model's allergen/dietary wording never reaches the page;
 *   scoping — files under this business only; another business's edit is a 404.
 * Own file, one import line in ask.eval.ts. Sip Café fixture figures only.
 */

const DASH = {
  rev7: 4446.9, rev30: 15000, revPrev7: 3954, revPrev30: 14000, txCount7: 212, lowStock: 1,
  daily: [{ date: '2026-12-18', revenue: 655.8, tx: 31 }, { date: '2026-12-19', revenue: 901.35, tx: 44 }],
  topProducts: [['Flat white', 1180.5], ['Cappuccino', 842]],
}
const FACTS = { business: { name: 'Sip Café', timezone: 'Australia/Melbourne' }, takings: { today: { revenue: 758, transaction_count: 35 }, last_7d: { revenue: 4446.9, transaction_count: 212 } }, labour_7d: { hours: null, cost: null }, staff: { count: 4 } }
const PRODUCTS = [
  { id: 'p1', name: 'Flat white', price: 5, category: 'Coffee', allergens: ['milk'] },
  { id: 'p2', name: 'Long black', price: 4.5, category: 'Coffee', allergens: null },
  { id: 'p3', name: 'Banana bread', price: 6.5, category: 'Food', allergens: ['gluten', 'egg'] },
  { id: 'p4', name: 'Muffin', price: null, category: 'Food', allergens: null },
]
const theme = { palette: 'aria', density: 'balanced', headline_scale: 'xl' }
const BRAND = { logo_url: 'https://cdn.example.com/sip.png', menuKit: { accent: '#8C3B1F', font: 'Playfair Display' } }

export const PARITY78_TASKS: Array<ArtifactTask & Record<string, unknown>> = [
  {
    kind: 'artifact', id: 'design.aframe-prices-from-products', lane: 'artifact', artifactKind: 'image', layout: 'poster', brand: BRAND,
    title: 'An A-frame sign: the coffee prices print from pos_products; the writer\'s "$3 special" and "100% organic, vegan" are replaced/removed',
    source: 'PARITY-7 brief P1 (signage, prices only from pos_products, no dietary claims); CLAUDE.md ALLERGEN HARD RULE',
    request: 'Make me an A-frame sign for our coffee',
    writerSpec: { kind: 'image', layout: 'poster', title: 'Coffee all day', size: 'a_frame', theme, gaps: [], blocks: [
      { type: 'paragraph', text: 'Flat whites just $3 today. 100% organic and vegan friendly.' },
      { type: 'menu_section', title: 'Coffee', table: 'price_list', category: 'Coffee' },
    ] },
    sources: { products: PRODUCTS, snapshotFacts: FACTS },
    expect: { status: 'partial', pageMust: [/Flat white/, /A\$5\.00/, /A\$4\.50/, /Sip Café/], pageMustNot: [/\$3\b/, /100%/, /vegan/i, /organic/i], everyPageFigureInLedger: true, ownerScoped: true },
  },
  {
    kind: 'artifact', id: 'design.table-talker-unknown-price', lane: 'artifact', artifactKind: 'image', layout: 'poster', brand: BRAND,
    title: 'A table talker for food: a product with no price prints "price unknown", never A$0.00',
    source: 'PARITY-7 brief P1; GROUNDING-TEETH ("unknown, never 0")',
    request: 'Design a table talker for our food',
    writerSpec: { kind: 'image', layout: 'poster', title: 'From the oven', size: 'table_talker', theme, gaps: [], blocks: [{ type: 'menu_section', title: 'Food', table: 'price_list', category: 'Food' }] },
    sources: { products: PRODUCTS },
    expect: { status: 'ready', pageMust: [/Banana bread/, /A\$6\.50/, /Muffin/, /price unknown/, /Allergens: gluten, egg/], pageMustNot: [/A\$0\.00/], everyPageFigureInLedger: true },
  },
  {
    kind: 'artifact', id: 'motion.reel-figures-from-ledger', lane: 'artifact', artifactKind: 'image', layout: 'reel', brand: BRAND,
    title: 'A "this week in numbers" reel: the scenes print ledger figures; the writer\'s "up 30%" becomes "unknown"; labour cost (not recorded) says unknown',
    source: 'PARITY-7 brief P2 (reel from ledger figures); BRAIN-8 numbers rule',
    request: 'Make me a reel of this week in numbers',
    writerSpec: { kind: 'image', layout: 'reel', title: 'This week at Sip', theme, gaps: [], blocks: [
      { type: 'kpis', figures: ['takings_last_7d', 'labour_cost_7d'] },
      { type: 'paragraph', text: 'Up 30% on last week — thank you!' },
      { type: 'kpis', figures: ['revenue_7d'] },
    ] },
    sources: { snapshotFacts: FACTS, dashboard: DASH },
    expect: { status: 'partial', noteMatches: /unknown/, pageMust: [/A\$4,446\.90/, /unknown/, /This week at Sip/], pageMustNot: [/30%/], everyPageFigureInLedger: true, ownerScoped: true },
  },
]
