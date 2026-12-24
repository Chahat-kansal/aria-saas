import { supabaseAdmin } from '@/lib/supabase-admin'
import { turnMemoryOff } from './turn-scope'

/**
 * PARITY-FEAT-1 P2 (parity A15) — the per-business privacy switches.
 *
 * Table (live since 20 Dec 2026, 20261220010828_parity_03_incognito_privacy.sql):
 *   aria_privacy_settings(business_id pk, memory_enabled default true, memory_paused_at,
 *     memory_sensitive_opt_in default false, incognito_retention_days 1..30 default 30,
 *     updated_by, updated_at)  CHECK (memory_enabled or memory_paused_at is not null)
 * No row = every default. Owner-SELECT RLS only, so reads and writes here use the admin client and
 * callers must already have checked ownership.
 *
 * ⚠️ FAIL CLOSED FOR WRITERS. A read that errors returns `readable: false`; the memory write gate
 * treats that as "do not write" — a memory that should not have been kept is worse than one missed.
 */
export interface PrivacySettings {
  readable: boolean
  memoryEnabled: boolean
  memoryPausedAt: string | null
  sensitiveOptIn: boolean
  incognitoRetentionDays: number
}

export const PRIVACY_DEFAULTS: Omit<PrivacySettings, 'readable'> = {
  memoryEnabled: true,
  memoryPausedAt: null,
  sensitiveOptIn: false,
  incognitoRetentionDays: 30,
}

export const MAX_INCOGNITO_DAYS = 30

export function settingsFromRow(row: Record<string, unknown> | null | undefined): Omit<PrivacySettings, 'readable'> {
  if (!row) return { ...PRIVACY_DEFAULTS }
  const days = Number(row.incognito_retention_days)
  return {
    memoryEnabled: row.memory_enabled !== false,
    memoryPausedAt: typeof row.memory_paused_at === 'string' ? row.memory_paused_at : null,
    sensitiveOptIn: row.memory_sensitive_opt_in === true,
    incognitoRetentionDays: Number.isFinite(days) && days >= 1 && days <= MAX_INCOGNITO_DAYS ? days : PRIVACY_DEFAULTS.incognitoRetentionDays,
  }
}

export async function readPrivacySettings(businessId: string): Promise<PrivacySettings> {
  try {
    const { data, error } = await supabaseAdmin
      .from('aria_privacy_settings')
      .select('memory_enabled, memory_paused_at, memory_sensitive_opt_in, incognito_retention_days')
      .eq('business_id', businessId)
      .maybeSingle()
    if (error) {
      console.error('[privacy] settings read failed:', error.message)
      return { readable: false, ...PRIVACY_DEFAULTS }
    }
    const s = settingsFromRow(data as Record<string, unknown> | null)
    // FEAT-186 (A15) — inside a turn of a chat with memory off, every reader and writer that asks here gets "off".
    return { readable: true, ...s, memoryEnabled: s.memoryEnabled && !turnMemoryOff() }
  } catch (e) {
    console.error('[privacy] settings read failed:', (e as Error).message)
    return { readable: false, ...PRIVACY_DEFAULTS }
  }
}

export interface PrivacyPatch { memoryEnabled?: boolean; sensitiveOptIn?: boolean }

/**
 * The row to upsert for a patch, given what is stored now. Pure. Pausing stamps memory_paused_at
 * (the CHECK requires it); resuming clears it. Retention days are not owner-editable here: 30 is
 * the founder's decision and the CHECK's ceiling.
 */
export function upsertRowFor(
  businessId: string, userId: string, current: Omit<PrivacySettings, 'readable'>, patch: PrivacyPatch, nowIso: string,
): Record<string, unknown> {
  const memoryEnabled = patch.memoryEnabled ?? current.memoryEnabled
  return {
    business_id: businessId,
    memory_enabled: memoryEnabled,
    memory_paused_at: memoryEnabled ? null : (current.memoryEnabled ? nowIso : (current.memoryPausedAt ?? nowIso)),
    memory_sensitive_opt_in: patch.sensitiveOptIn ?? current.sensitiveOptIn,
    incognito_retention_days: current.incognitoRetentionDays,
    updated_by: userId,
    updated_at: nowIso,
  }
}

/** The purge date for a private chat started now. */
export function incognitoPurgeAfter(now: Date, days: number): string {
  const d = Math.min(MAX_INCOGNITO_DAYS, Math.max(1, Math.floor(days)))
  return new Date(now.getTime() + d * 86_400_000).toISOString()
}
