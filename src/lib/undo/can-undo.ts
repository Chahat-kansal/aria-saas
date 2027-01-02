/**
 * M89 — the one list of what can be taken back after a yes. The approval cards read it BEFORE the press; nothing a model says about undo is used.
 * can-undo.test.ts checks it against the code: every action Aria can carry out is here, and each `true` is one whose change the executor writes
 * down for the one-hour undo (M90, ./undo.ts). Anything not listed has no undo, and is never said to have one.
 */
import type { ActionType } from '@/lib/aria/ask/action-planner'

/** What Aria carries out from a chat or a plan. */
export const ACTION_UNDO: Record<ActionType, boolean> = {
  bulk_price_update: true, mark_products: true, adjust_stock: true, set_low_stock_threshold: true, create_promotion: true, apply_category_discount: true, update_promotion: true,
  // A draft, an invoice, an order or a helper is taken back by hand on its own page; a message, not at all.
  create_roster: false, create_invoice: false, approve_po_draft: false, create_agent: false, send_message: false, receive_delivery: false, stock_count: false,
}
/**
 * The waiting items where a yes does something at once (the hooks in api/owner/decisions). A yes to any other only records the answer.
 * no: it has left Aria · by hand: the owner can end it on its own page · nothing: it only looks something up.
 */
export const DECISION_UNDO: Record<string, 'no' | 'by hand' | 'nothing'> = {
  refund_owed: 'no', // the money goes back to the customer
  connector_write: 'no', // an email, a message, an event, a file or a draft in another program
  email_thread_reply: 'no', // an email that has gone out
  connector_read: 'nothing',
  reward_window: 'by hand', // an offer that ends by itself after two hours, or sooner on the offers page
}
export const canUndoAction = (type: unknown): boolean => typeof type === 'string' && Object.prototype.hasOwnProperty.call(ACTION_UNDO, type) && ACTION_UNDO[type as ActionType]
export const cannotUndoDecision = (kind: unknown): boolean => typeof kind === 'string' && Object.prototype.hasOwnProperty.call(DECISION_UNDO, kind) && DECISION_UNDO[kind] === 'no'
export const CANNOT_UNDO = 'This cannot be undone.'
