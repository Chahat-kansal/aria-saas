// PARITY-7/8 — shared server helpers for the board / live-numbers / mini-app routes. Every read is
// scoped `.eq('business_id', bid)` (the caller resolved bid server-side via artifactCaller), and a head
// of the wrong kind is treated exactly like a missing one (404 — no probing).

import { supabaseAdmin } from '@/lib/supabase-admin'
import type { DedicatedKind } from './dedicated'

export interface DedicatedListItem { id: string; title: string; status: string; status_note: string | null; created_at: string }

export async function listDedicated(bid: string, kind: DedicatedKind): Promise<DedicatedListItem[]> {
  const { data, error } = await supabaseAdmin.from('aria_task_outputs')
    .select('id, title, status, status_note, created_at')
    .eq('business_id', bid).eq('kind_detail', kind)
    .order('created_at', { ascending: false }).limit(50)
  if (error) throw new Error('Could not list: ' + error.message)
  return (data ?? []) as DedicatedListItem[]
}

/** Starting heads are created with kind_detail so they list before the first version lands. */
export async function tagHead(bid: string, id: string, kind: DedicatedKind): Promise<void> {
  const { error } = await supabaseAdmin.from('aria_task_outputs').update({ kind_detail: kind }).eq('business_id', bid).eq('id', id)
  if (error) throw new Error('Could not tag the new item: ' + error.message)
}

export async function readDedicatedHead(bid: string, id: string, kind: DedicatedKind): Promise<{ id: string; title: string; status: string; status_note: string | null; snapshot: Record<string, unknown>; created_at: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data, error } = await supabaseAdmin.from('aria_task_outputs')
    .select('id, title, status, status_note, data_snapshot, kind_detail, created_at')
    .eq('business_id', bid).eq('id', id).maybeSingle()
  if (error) throw new Error('Could not read: ' + error.message)
  if (!data || data.kind_detail !== kind) return null
  return { id: String(data.id), title: String(data.title ?? ''), status: String(data.status), status_note: (data.status_note as string | null) ?? null, snapshot: (data.data_snapshot ?? {}) as Record<string, unknown>, created_at: String(data.created_at) }
}
