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
  return c.status ?? 'draft'
}
