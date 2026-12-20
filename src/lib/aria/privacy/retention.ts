import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * PARITY-14+15 P2 (P6) — HOW LONG ARIA KEEPS THINGS, chosen by the owner.
 * Columns (ddl-pack 11, live): aria_privacy_settings.chat_retention_days / files_retention_days
 * (NULL = keep) and evidence_retention_days (NOT NULL, default 180). The CHECK allows exactly
 * 30, 90, 180, 365, 730. Private (incognito) chats keep their own fixed 30 days.
 *
 * Saving a choice only RECORDS it. The purge that acts on it (aria_retention_purge + the files sweep,
 * /api/cron/retention-purge) is built but NOT scheduled — see RUN-PARITY-14-15 (PARKED: deletion).
 * The settings response says so (`purge_active`), so the page never claims removal it is not doing.
 */
export const RETENTION_CHOICES = [30, 90, 180, 365, 730] as const
export type RetentionDays = (typeof RETENTION_CHOICES)[number]

export interface Retention {
  chat_days: RetentionDays | null
  files_days: RetentionDays | null
  evidence_days: RetentionDays
}

export const RETENTION_DEFAULT: Retention = { chat_days: null, files_days: null, evidence_days: 180 }

export function isRetentionChoice(v: unknown): v is RetentionDays {
  return typeof v === 'number' && (RETENTION_CHOICES as readonly number[]).includes(v)
}

/** Pure: a requested change → the columns to write, or an error. null means "keep forever" (not evidence). */
export function retentionPatch(body: Record<string, unknown>): { ok: true; cols: Record<string, number | null> } | { ok: false; error: string } {
  const cols: Record<string, number | null> = {}
  for (const [key, col, nullable] of [['chat_days', 'chat_retention_days', true], ['files_days', 'files_retention_days', true], ['evidence_days', 'evidence_retention_days', false]] as const) {
    if (!(key in body)) continue
    const v = body[key]
    if (v === null && nullable) cols[col] = null
    else if (isRetentionChoice(v)) cols[col] = v
    else return { ok: false, error: `${key} must be one of ${RETENTION_CHOICES.join(', ')}${nullable ? ' or null (keep)' : ''}` }
  }
  if (Object.keys(cols).length === 0) return { ok: false, error: 'chat_days, files_days or evidence_days required' }
  return { ok: true, cols }
}

export async function readRetention(businessId: string): Promise<Retention & { readable: boolean }> {
  const { data, error } = await supabaseAdmin.from('aria_privacy_settings')
    .select('chat_retention_days, files_retention_days, evidence_retention_days').eq('business_id', businessId).limit(1).maybeSingle()
  if (error) { console.error('[retention] read failed:', error.message); return { ...RETENTION_DEFAULT, readable: false } }
  const r = (data ?? {}) as Record<string, unknown>
  return {
    chat_days: isRetentionChoice(r.chat_retention_days) ? r.chat_retention_days : null,
    files_days: isRetentionChoice(r.files_retention_days) ? r.files_retention_days : null,
    evidence_days: isRetentionChoice(r.evidence_retention_days) ? r.evidence_retention_days : 180,
    readable: true,
  }
}

export async function saveRetention(businessId: string, userId: string, cols: Record<string, number | null>): Promise<void> {
  // Upsert names only the retention columns (+ who/when); an existing row's other switches are untouched,
  // and a new row takes the table defaults for them (memory on, sensitive off).
  const { error } = await supabaseAdmin.from('aria_privacy_settings')
    .upsert({ business_id: businessId, ...cols, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'business_id' })
  if (error) throw new Error('retention save failed: ' + error.message)
}

/** Whether the purge job is switched on (env ARIA_RETENTION_PURGE=on). Off by default — see header. */
export function retentionPurgeActive(env: Record<string, string | undefined> = process.env): boolean {
  return env.ARIA_RETENTION_PURGE === 'on'
}
