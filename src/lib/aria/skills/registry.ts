/**
 * PARITY-10 P1 — THE BUILT-IN JOB SKILLS, and how a message invokes one.
 *
 * `/bas`, `/order`, `/roster`, `/menu`, `/close`, `/reviews` (and their aliases) run the skill's code
 * runner in the `skill` lane — no classifier spend, no model call. A slash that matches nothing here is
 * looked up as an owner-taught skill (taught.ts); a slash that matches neither falls through untouched.
 */
import type { JobSkill, JobSkillCard } from './types'
import { runBasPrep, runSupplierOrder, runNextWeekRoster, runMenuCosting, runEndOfDay, runReviewReplies } from './runners'

export const JOB_SKILLS: readonly JobSkill[] = [
  {
    id: 'bas', slash: 'bas', aliases: ['gst', 'bas-prep'], name: 'BAS prep', icon: '🧾',
    description: 'GST totals for the quarter you are lodging, as a worksheet for you or your accountant.',
    instructions: 'Total completed sales for the BAS quarter, split GST, GST-free, WET and LCT from each sale\'s stored tax breakdown, fill G1, G3 and 1A, leave 1B for your bills, and make a downloadable worksheet.',
    allowedTools: ['pos_sales (completed, read)', 'artifact maker (worksheet)'],
    output: 'worksheet', template: 'G1 · G3 · 1A · 1B table + notes + worksheet file',
    costTier: 'standard', roleFlag: 'can_view_reports', run: runBasPrep,
  },
  {
    id: 'order', slash: 'order', aliases: ['supplier-order', 'weekly-order', 'reorder'], name: 'Weekly supplier order', icon: '📦',
    description: 'Draft this week\'s order per supplier from stock on hand and the last 28 days of sales.',
    instructions: 'Work out every tracked product below its cover, size the order from sales velocity and pack sizes, group it by supplier, and save it as draft purchase orders for your approval. Nothing is sent.',
    allowedTools: ['pos_outlet_inventory (read)', 'pos_sale_items (read)', 'pos_suppliers (read)', 'purchase_order_drafts (draft only)'],
    output: 'order_draft', template: 'per-supplier table · total · "nothing sent"',
    costTier: 'free', roleFlag: 'can_create_purchase_orders', run: runSupplierOrder,
  },
  {
    id: 'roster', slash: 'roster', aliases: ['next-roster', 'rota'], name: 'Next week\'s roster', icon: '🗓️',
    description: 'Roll your last roster forward to next week, skip leave, and price it against the award.',
    instructions: 'Take the most recent roster with shifts, move every shift to the same day and time next week, drop anyone inactive or on approved leave, and price each shift with the award engine (penalty rates included). Shown as a proposal — nothing is saved or published.',
    allowedTools: ['pos_rosters (read)', 'staff_members (read)', 'staff_leave (read)', 'award pay engine'],
    output: 'roster_proposal', template: 'day · who · time · hours · cost table + totals + flags',
    costTier: 'free', roleFlag: 'can_manage_staff', run: runNextWeekRoster,
  },
  {
    id: 'menu', slash: 'menu', aliases: ['margins', 'menu-costing', 'costing'], name: 'Menu costing review', icon: '🍽️',
    description: 'Margin on every item with a real cost, thinnest first, and what earns you the most.',
    instructions: 'Read each active item\'s price and its cost from the canonical cost resolver, compute margin on the menu price, rank thinnest first with the last 28 days of sales beside it, and list the items whose cost is unknown. Changes no prices.',
    allowedTools: ['pos_products (read)', 'cost resolver (read)', 'pos_sale_items (read)'],
    output: 'margin_review', template: 'item · price · cost · margin · sold table + top earners + unknown costs',
    costTier: 'free', roleFlag: 'can_view_cost_price', run: runMenuCosting,
  },
  {
    id: 'close', slash: 'close', aliases: ['eod', 'end-of-day', 'close-up'], name: 'End-of-day close', icon: '🌙',
    description: 'Today\'s takings, payment split, refunds, voids, best sellers and the cash drawer.',
    instructions: 'Sum today\'s completed sales on the venue\'s own calendar day, split them by payment method, count refunds and voids, name the three best sellers, and report the cash drawer variance if it has been closed.',
    allowedTools: ['pos_sales (read)', 'pos_sale_items (read)', 'pos_cash_sessions (read)'],
    output: 'close_summary', template: 'takings · payments · refunds/voids · best sellers · drawer',
    costTier: 'free', roleFlag: 'can_close_register', run: runEndOfDay,
  },
  {
    id: 'reviews', slash: 'reviews', aliases: ['review-replies', 'replies'], name: 'Google review replies', icon: '⭐',
    description: 'Draft a reply to each unanswered Google review. Drafts only — you post them.',
    instructions: 'List the unanswered Google reviews, newest first, and draft a short reply to each that thanks or apologises without promising anything. Nothing is posted.',
    allowedTools: ['google_reviews (read)'],
    output: 'reply_drafts', template: 'reviewer · stars · quote · draft reply',
    costTier: 'free', roleFlag: 'can_manage_customers', run: runReviewReplies,
  },
]

export function jobSkillCard(s: JobSkill): JobSkillCard {
  return {
    id: s.id, slash: s.slash, aliases: s.aliases, name: s.name, icon: s.icon, description: s.description,
    instructions: s.instructions, allowed_tools: s.allowedTools, output: s.output, template: s.template,
    cost_tier: s.costTier, role_flag: s.roleFlag,
  }
}

import { SKILL_SLASH_RE as SLASH_RE } from './invoke'
export { SLASH_RE }

export function slashOf(message: string): string | null {
  const m = message.match(SLASH_RE)
  return m ? m[1].toLowerCase() : null
}

export function findJobSkill(slug: string | null): JobSkill | null {
  if (!slug) return null
  const s = slug.toLowerCase()
  return JOB_SKILLS.find(k => k.slash === s || k.aliases.includes(s)) ?? null
}
