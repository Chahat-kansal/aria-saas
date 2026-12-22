import { supabaseAdmin } from '@/lib/supabase-admin'

// BROKEN-WRITES-1 — the table allows success | partial | failed. 'running' and 'error' were refused, so no
// sync was ever logged. A run in progress is 'partial' with no completed_at; getLastSync reads it back.

export async function logSyncStart(
  businessId: string,
  integrationKey: string,
  eventType: string,
): Promise<string> {
  const { data, error } = await supabaseAdmin.from('pos_integration_sync_events').insert({
    business_id: businessId,
    integration_key: integrationKey,
    event_type: eventType,
    status: 'partial',
    records_count: 0,
    started_at: new Date().toISOString(),
  }).select('id').single()
  if (error) console.error('[sync-logger] start not logged:', error.message)
  return (data as { id: string } | null)?.id ?? ''
}

export async function logSyncComplete(
  eventId: string,
  recordsCount: number,
  errorMessage?: string,
): Promise<void> {
  if (!eventId) return
  const { error } = await supabaseAdmin.from('pos_integration_sync_events').update({
    status: errorMessage ? 'failed' : 'success',
    records_count: recordsCount,
    error_message: errorMessage ?? null,
    completed_at: new Date().toISOString(),
  }).eq('id', eventId)
  if (error) console.error('[sync-logger] finish not logged:', error.message)
}

export async function getLastSync(
  businessId: string,
  integrationKey: string,
): Promise<{ status: string; records_count: number; started_at: string } | null> {
  const { data } = await supabaseAdmin.from('pos_integration_sync_events')
    .select('status, records_count, started_at, completed_at')
    .eq('business_id', businessId)
    .eq('integration_key', integrationKey)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!data) return null
  const { completed_at, ...run } = data
  return run.status === 'partial' && !completed_at ? { ...run, status: 'running' } : run
}
