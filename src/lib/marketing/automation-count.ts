// FIX-ROUND-4A P6 (phone audit rows 45 / third pass) — Marketing showed "Active automations 2" while
// Winback said "Automations (0 active)". Marketing's figure was a hard-coded '2'. The only automation
// store is `winback_automations` (verified live: the one table matching %automation%), read through
// GET /api/aria/winback-automations. Both pages now count it with this one function.

export interface AutomationLike { is_active?: boolean | null }

/** Active automations, or null when the list could not be read (unknown, never 0). */
export function activeAutomationCount(list: AutomationLike[] | null | undefined): number | null {
  if (!Array.isArray(list)) return null
  return list.filter(a => a.is_active === true).length
}
