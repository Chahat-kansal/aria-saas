/**
 * BROKEN-WRITES-1 (B12) — campaigns.status allows scheduled | sent | completed | active only.
 * What the Marketing screen calls draft, sending and failed is therefore stored in the columns around it:
 *   draft   = 'scheduled', no time set, no people counted yet (the winback queue sets recipients_count)
 *   sending = 'active' with a sent_at and no completed_at
 *   failed  = failed_at or error set, and nothing sent
 */
export interface CampaignStatusRow {
  status?: string | null; type?: string | null; scheduled_at?: string | null; sent_at?: string | null
  completed_at?: string | null; failed_at?: string | null; error?: string | null; recipients_count?: number | null
}

export function campaignStatus(c: CampaignStatusRow): string {
  if ((c.failed_at || c.error) && !c.sent_at) return 'failed'
  if (c.status === 'scheduled' && !c.scheduled_at && !c.sent_at && !c.recipients_count) return 'draft'
  if (c.status === 'active' && c.sent_at && !c.completed_at && c.type !== 'winback_sequence') return 'sending'
  // SCHEDULED-SEND-1 — a time alone is not a yes. Nothing goes out until the number of people has been approved.
  if (c.status === 'scheduled' && c.scheduled_at && !c.sent_at && c.recipients_count == null) return 'draft'
  return c.status ?? 'draft'
}
/** More than a day late is an old offer: it is not sent by itself any more. */
export const LATE_MS = 24 * 3600_000
/** later = approved and waiting. ask = has a time still to come, and no yes yet. missed = its time passed without it going out. */
export function planOf(c: CampaignStatusRow, now = Date.now()): 'later' | 'ask' | 'missed' | null {
  if (c.status !== 'scheduled' && c.status !== 'draft') return null
  const at = c.scheduled_at ? Date.parse(c.scheduled_at) : NaN
  if (c.sent_at || !Number.isFinite(at)) return null
  if (c.recipients_count != null) return at > now - LATE_MS ? 'later' : 'missed'
  return at > now ? 'ask' : 'missed'
}
