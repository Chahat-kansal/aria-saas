import { workOf } from './practice'
import type { AgentRow } from './versions'

/** M45 — what an agent may look at and what it may make, in the owner's words, taken from the same list its code runs under. Pure. */
export const PLAIN: Record<string, { reads?: string; makes?: string }> = {
  'pos_sales (completed, read)': { reads: 'Your completed sales' },
  'pos_sales (read)': { reads: 'Your sales, refunds and voids' },
  'pos_sale_items (read)': { reads: 'What was sold' },
  'pos_cash_sessions (read)': { reads: 'The cash drawer count' },
  'pos_outlet_inventory (read)': { reads: 'Stock on hand' },
  'pos_suppliers (read)': { reads: 'Your suppliers and their delivery days' },
  'pos_products (read)': { reads: 'Your items and prices' },
  'cost resolver (read)': { reads: 'What each item costs you' },
  'pos_rosters (read)': { reads: 'Your rosters' },
  'staff_members (read)': { reads: 'Your staff and their pay rates' },
  'staff_leave (read)': { reads: 'Approved leave' },
  'staff_availability (read)': { reads: 'When staff can work' },
  'business_hours (read)': { reads: 'Your opening hours' },
  'award pay engine': { reads: 'Award pay rules' },
  'google_reviews (read)': { reads: 'Your Google reviews' },
  'pos_customers (name only)': { reads: 'Customer names, not phone numbers or emails' },
  'purchase_order_drafts (draft only)': { makes: 'Draft orders that wait for your approval' },
  'artifact maker (worksheet)': { makes: 'A worksheet, when you ask for it in chat' },
  'aria_outcomes (read)': { reads: 'What changed after you approved something' },
  'aria_autopilot_actions roster edits (read)': { reads: 'Roster changes you made' },
}
export const NEVER = 'It never sends a message, places an order, pays anyone, or changes a price, your stock or the roster.'

export function knowsOf(a: Pick<AgentRow, 'task_prompt' | 'spec'>): { told: string; reads: string[]; makes: string[]; never: string } {
  const work = workOf(a)
  if ('skills' in work) {
    const tools = [...new Set(work.skills.flatMap(s => s.allowedTools))].map(t => PLAIN[t] ?? { reads: t })
    return { told: work.skills.map(s => s.instructions).join(' '), reads: tools.flatMap(t => t.reads ?? []), makes: [...tools.flatMap(t => t.makes ?? []), 'A note of the result, kept for you'], never: NEVER }
  }
  return {
    told: a.task_prompt, never: NEVER,
    reads: ['Your sales, stock, customers, bookings, calendar and online orders', 'Your bank balance, if a bank is connected', 'Your reviews and business details', 'The web, if web search is on'],
    makes: [work.does === 'dashboard' ? 'A sales view' : work.does === 'file' ? 'A file' : 'A document', 'It uses Aria’s paid AI, so a spending limit applies'],
  }
}
