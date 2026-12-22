/**
 * STEAL-1 — the owner's switches for the loyalty extras, one document per venue.
 * Stored as an agent_settings row (agent_type 'loyalty_extras', enabled=false: it is data, not an
 * agent), written through the inbox's compare-and-swap writer. No new schema.
 */
import { loadDoc, mutateDoc } from '@/lib/inbox/store'

export interface LoyaltyExtras {
  /** Credit a new member to the person who signed them up. On unless the owner turns it off. */
  join_credit: { enabled: boolean }
  /** Offer one optional extra during an online booking. OFF until the owner turns it on. */
  booking_boost: { enabled: boolean }
}

const flag = (raw: unknown, key: string, fallback: boolean): boolean => {
  const section = raw && typeof raw === 'object' ? (raw as Record<string, unknown>)[key] : null
  const v = section && typeof section === 'object' ? (section as Record<string, unknown>).enabled : undefined
  return typeof v === 'boolean' ? v : fallback
}

export function normaliseExtras(raw: unknown): LoyaltyExtras {
  return {
    join_credit: { enabled: flag(raw, 'join_credit', true) },
    booking_boost: { enabled: flag(raw, 'booking_boost', false) },
  }
}

/** Throws when the settings cannot be read: a caller must never mistake "unreadable" for "on". */
export async function loadExtras(businessId: string): Promise<LoyaltyExtras> {
  return normaliseExtras((await loadDoc(businessId, 'loyalty_extras')).config)
}

export async function saveExtras(businessId: string, patch: { join_credit?: boolean; booking_boost?: boolean }): Promise<LoyaltyExtras> {
  const { doc } = await mutateDoc(businessId, 'loyalty_extras', normaliseExtras, cur => ({
    doc: {
      join_credit: { enabled: patch.join_credit ?? cur.join_credit.enabled },
      booking_boost: { enabled: patch.booking_boost ?? cur.booking_boost.enabled },
    },
  }))
  return doc
}
