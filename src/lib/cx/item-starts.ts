/**
 * ITEM-STARTS — what an item comes with, set by its owner: which options are on when a customer opens it, and what each
 * one adds. Lists are shared ("Build Your Wrap" serves two wraps), so a change for one item gives that item its own copy.
 * PURE: the route does the reading and writing.
 */
import { optionCents, type OptionPriceRow } from '@/lib/pos/option-price'

export interface StartOption { id: string; name: string; on: boolean; /** Dollars added. */ price: number; /** Taken off the list. */ gone?: boolean }
export interface AddedOption { name: string; on: boolean; price: number }
export interface StartGroup { name: string; selection_type?: string | null; max?: number | null }
export type StoredOption = OptionPriceRow & { id: string; name: string; is_default: boolean | null }

/** One choice only, as the customer's item page decides it. */
export const oneOnly = (g: StartGroup) => g.selection_type !== 'multi' && g.selection_type !== 'multi_quantity' && Number(g.max ?? 1) <= 1

/** What the item costs when it is opened, before the customer touches anything. */
export const opensAt = (price: number, chosen: ReadonlyArray<{ on: boolean; price: number; gone?: boolean }>) =>
  Math.round(((Number(price) || 0) + chosen.reduce((s, o) => s + (o.on && !o.gone ? Number(o.price) || 0 : 0), 0)) * 100) / 100

/** Why this cannot be saved, in words for the owner; null when it can. */
export function startsProblem(g: StartGroup, stored: readonly StoredOption[], sent: readonly StartOption[], added: readonly AddedOption[]): string | null {
  const known = new Set(stored.map(o => o.id))
  if (sent.length !== stored.length || new Set(sent.map(o => o.id)).size !== sent.length || sent.some(o => !known.has(o.id))) return 'This list has changed since you opened it. Please reload the page and try again.'
  const left = [...sent.filter(o => !o.gone), ...added], on = left.filter(o => o.on).length
  if (!left.length) return 'Keep at least one option in "' + g.name + '".'
  if (oneOnly(g) && on > 1) return 'Only one option can be on at the start in "' + g.name + '".'
  if (!oneOnly(g) && Number(g.max) > 0 && on > Number(g.max)) return 'Customers can pick up to ' + g.max + ' in "' + g.name + '", so no more than that can be on at the start.'
  const names = left.map(o => ('id' in o ? stored.find(s => s.id === o.id)!.name : o.name).trim().toLowerCase())
  if (names.some(n => !n)) return 'Give the new option a name.'
  if (added.some(a => names.filter(n => n === a.name.trim().toLowerCase()).length > 1)) return 'That option is already on the list.'
  return null
}

/** Only what really changed, so an untouched option is never rewritten. */
export interface OptionChange { id: string; is_default?: boolean; price_adjustment?: number; is_active?: false }
export function changedOptions(stored: readonly StoredOption[], sent: readonly StartOption[]): OptionChange[] {
  return sent.flatMap((o): OptionChange[] => {
    const was = stored.find(s => s.id === o.id)!, cents = Math.round(o.price * 100)
    if (o.gone) return [{ id: o.id, is_active: false, is_default: false }]
    const d = { ...(!!was.is_default !== o.on ? { is_default: o.on } : {}), ...(optionCents(was) !== cents ? { price_adjustment: cents / 100 } : {}) }
    return Object.keys(d).length ? [{ id: o.id, ...d }] : []
  })
}
