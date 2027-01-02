import { slugify, taughtInstructions, type TaughtSpec } from './taught'
import { cleanSteps } from './checklist-read'

/** S2-2 — whether a checked list can be given to Aria, or to staff. Server side; the page splits the words with ./checklist-read. */
export const ARIA_STEPS = 12, STAFF_STEPS = 25

/** For Aria, or why not. What she is told has a limit, and a list cut off half way would be followed half way. */
export function forAria(name: string, steps: readonly string[]): { spec: TaughtSpec } | { error: string } {
  const list = cleanSteps(steps), spec = { name: name.trim().slice(0, 60), slash: slugify(name), steps: list, base: null }
  if (!spec.name) return { error: 'Give the list a name.' }
  if (!list.length) return { error: 'Write at least one step.' }
  if (list.length > ARIA_STEPS) return { error: `Aria follows up to ${ARIA_STEPS} steps. This has ${list.length}, so join some or take some out.` }
  const last = list[list.length - 1]
  return taughtInstructions(spec).includes(`${list.length}. ${last}`) ? { spec } : { error: 'These steps are too long for Aria to follow all of them. Shorten them.' }
}
export function forStaff(name: string, steps: readonly string[]): { items: string[] } | { error: string } {
  const list = cleanSteps(steps).map(s => s.slice(0, 120))
  return !name.trim() ? { error: 'Give the list a name.' } : !list.length ? { error: 'Write at least one step.' } : list.length > STAFF_STEPS ? { error: `A staff list holds up to ${STAFF_STEPS} jobs. This has ${list.length}.` } : cleanSteps(steps).some(s => s.length > 120) ? { error: 'A staff job can be up to 120 letters. One of these is longer.' } : { items: list }
}
