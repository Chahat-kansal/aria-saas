import { z } from 'zod'

// M20 EXECUTOR-FIX — "every action names its targets or refuses".
//
// Three measured defects in the Ask Aria executor, all of the same shape — the executor acted on
// rows nobody named:
//
//   1. `adjust_stock` with no product named fell through to `.limit(10)` with no filter and
//      adjusted the first ten products of the business ("Done — 10 changes"). Ten is under the
//      mass threshold of twenty, so the backstop never saw it. (Recorded in works/capabilities.ts;
//      the Works runner refuses first, but the Ask Aria path calls the executor directly.)
//   2. The three bulk actions with no category, brand or product list targeted EVERY product, and
//      for a business with twenty or fewer products ran with no confirmation at all.
//   3. The mass threshold was checked on the rows FETCHED, after `.limit(500)`. A filter matching
//      800 products asked to confirm "500" and then changed 500 of the 800, silently.
//
// And one of a second shape — a payload that cannot mean anything still ran:
//   4. an unknown `adjust_type` SUBTRACTED (the else-branch), an unknown `price_change_type`
//      changed nothing and reported success, an absent `threshold` wrote NaN.
//
// This module is pure (no database), so the rules are tested directly; the executor only calls it.

/** The bulk paths fetch at most this many rows. A match larger than this is refused, not truncated. */
export const TARGET_ROW_LIMIT = 500
/** `adjust_stock` fetches at most this many name matches. More than this is refused, not truncated. */
export const STOCK_MATCH_LIMIT = 10

const named = (v: unknown): boolean => typeof v === 'string' && v.trim() !== ''
const listed = (v: unknown): boolean => Array.isArray(v) && v.length > 0

export type TargetCheck = { ok: true; unfiltered: boolean } | { ok: false; error: string }

/**
 * Does the payload say WHICH rows? Run AFTER the executor's payload normalisation.
 * `unfiltered: true` means "this would touch every product" — allowed only with an explicit confirm.
 */
export function checkTargets(type: string, payload: Record<string, unknown> | null | undefined): TargetCheck {
  const p = payload ?? {}
  switch (type) {
    case 'adjust_stock':
      return named(p.product_id) || named(p.product_name)
        ? { ok: true, unfiltered: false }
        : { ok: false, error: 'No product was named, so nothing was changed. Tell me which product to adjust.' }
    case 'bulk_price_update':
      return { ok: true, unfiltered: !(listed(p.lines) || named(p.category) || named(p.brand)) }
    case 'mark_products':
      return { ok: true, unfiltered: !(listed(p.product_ids) || named(p.category) || named(p.brand)) }
    case 'set_low_stock_threshold':
      return { ok: true, unfiltered: !(named(p.category) || named(p.brand)) }
    default:
      return { ok: true, unfiltered: false }
  }
}

export type MassDecision =
  | { action: 'proceed' }
  | { action: 'confirm'; count: number; error: string }
  | { action: 'refuse'; error: string }

/**
 * `matched` is the TRUE number of rows the filter matches (the database's exact count), not the
 * number fetched. Order matters: a match too large to apply in full is refused even when confirmed,
 * because confirming "800" and changing 500 is the defect.
 */
export function massDecision(a: {
  matched: number; limit: number; threshold: number; unfiltered: boolean; confirmed: boolean
}): MassDecision {
  if (a.matched > a.limit) {
    return {
      action: 'refuse',
      error: `This matches ${a.matched} products, more than the ${a.limit} one action can change, so nothing was changed. Narrow it by category or brand.`,
    }
  }
  if (a.unfiltered && !a.confirmed) {
    return {
      action: 'confirm', count: a.matched,
      error: `No category, brand or product was named, so this would change ALL ${a.matched} products — reply "confirm" to proceed.`,
    }
  }
  if (a.matched > a.threshold && !a.confirmed) {
    return { action: 'confirm', count: a.matched, error: `This will change ${a.matched} products — reply "confirm" to proceed.` }
  }
  return { action: 'proceed' }
}

// A number the model may send as 5 or "5". null, "" and undefined are NOT a number: coercing them
// to 0 is how an absent threshold became a real write.
const num = z.preprocess(v => (v === null || v === '' ? undefined : v), z.coerce.number().finite())

const SCHEMAS: Record<string, z.ZodTypeAny> = {
  adjust_stock: z.object({
    adjust_type: z.enum(['add', 'subtract', 'set']),
    quantity: num.pipe(z.number().min(0)),
  }).passthrough(),
  set_low_stock_threshold: z.object({
    threshold: num.pipe(z.number().min(0)),
  }).passthrough(),
  mark_products: z.object({
    field: z.enum(['is_active', 'age_restricted']),
    value: z.union([z.boolean(), z.enum(['true', 'false'])]),
  }).passthrough(),
  bulk_price_update: z.object({
    lines: z.array(z.object({ product_id: z.string().min(1), to: num.pipe(z.number().min(0)) }).passthrough()).optional(),
    price_change_type: z.enum(['set', 'increase_pct', 'decrease_pct', 'increase_abs', 'decrease_abs']).optional(),
    price_change_value: num.optional(),
  }).passthrough().refine(
    p => (Array.isArray(p.lines) && p.lines.length > 0) || (p.price_change_type !== undefined && p.price_change_value !== undefined),
    { message: 'no price change was given' },
  ),
}

const LABEL: Record<string, string> = {
  adjust_stock: 'stock adjustment', set_low_stock_threshold: 'low-stock level',
  mark_products: 'product change', bulk_price_update: 'price change',
}

/**
 * null when the payload is usable; otherwise one plain sentence saying what is missing.
 * Only the four actions above are checked — every other action type passes untouched.
 * Run AFTER the executor's payload normalisation, so the planner's known key variants still work.
 */
export function validateActionPayload(type: string, payload: Record<string, unknown> | null | undefined): string | null {
  const schema = SCHEMAS[type]
  if (!schema) return null
  const r = schema.safeParse(payload ?? {})
  if (r.success) return null
  const first = r.error.issues[0]
  const where = first.path.length ? String(first.path[0]) : 'the request'
  return `That ${LABEL[type]} is missing something I need (${where}: ${first.message.toLowerCase()}), so nothing was changed.`
}
