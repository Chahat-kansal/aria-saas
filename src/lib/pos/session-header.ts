/**
 * FIX-ROUND-3A Phase 3 — what the POS home header may say about the open register (phone audit 2, N4).
 *
 * The header printed `session.opened_by` — the auth user UUID ("· e4b3703a-784c-…") — and the open
 * time with no date, in the browser's zone, for a session more than 24 h old. These helpers turn the
 * session row into words an owner reads; a raw id can never come out of them.
 * Display only: nothing here touches the sale path.
 */
import { formatVenueInstant } from '@/lib/aria/venue-clock'

export function openedByLabel(p: {
  openedBy: string | null | undefined
  ownerUserId: string | null | undefined
  ownerName: string | null | undefined
  viewerUserId: string | null | undefined
}): string | null {
  if (!p.openedBy) return null
  if (p.ownerUserId && p.openedBy === p.ownerUserId) {
    const first = (p.ownerName ?? '').trim().split(/\s+/)[0]
    if (first) return first
    return p.viewerUserId === p.openedBy ? 'you' : 'the owner'
  }
  if (p.viewerUserId && p.openedBy === p.viewerUserId) return 'you'
  return 'a team member'
}

/** "today at 9:02 am AEDT" / "yesterday at 1:44 am AEDT" / "Thu 17 Dec at 8:10 am AEDT" — venue clock, with a date when it isn't today. */
export function openedAtLabel(openedAt: string | null | undefined, tz: string | null | undefined, now: Date = new Date()): string | null {
  return formatVenueInstant(openedAt ?? null, tz ?? null, now)
}

/** The register's state for an insight line — never "open the register" while one is open. */
export function noSalesYetLine(bizName: string, registerOpen: boolean): string {
  return registerOpen
    ? `No sales yet today at ${bizName}. The register is open and ready.`
    : `No sales yet today at ${bizName}. Open the register and start selling!`
}
