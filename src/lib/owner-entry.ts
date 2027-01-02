/**
 * GAPS-1 (B4) — ONE DOOR INTO THE OWNER APP.
 *
 * The owner app lives at /owner/<slug>/…, and the slug is not something a menu, a chat reply or a
 * notification should have to know. `/owner?to=jobs` resolves the signed-in person's active venue and
 * lands on the right tab. Only the tabs below are accepted — anything else opens Today, so the query
 * can never be used to redirect somewhere of a stranger's choosing.
 */
export const OWNER_TABS = ['decisions', 'jobs', 'aria', 'autopilot', 'tile', 'phone'] as const
export type OwnerTab = (typeof OWNER_TABS)[number]

export function ownerAppPath(slug: string, to?: string | null, id?: string | null): string {
  const base = '/owner/' + encodeURIComponent(slug)
  // M99 — the evidence for one card dispute.
  if (to === 'dispute' && id && /^[0-9a-f-]{36}$/i.test(id)) return base + '/dispute/' + id
  return to && (OWNER_TABS as readonly string[]).includes(to) ? base + '/' + to : base
}
