import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveMembership } from '@/lib/access/membership'
import type { AgentRow } from './versions'

/** M46 — the owner, or a manager they linked. Nobody else may see or change an agent. */
export async function agentManager(businessId: string | null | undefined): Promise<{ userId: string; who: 'owner' | 'manager' } | NextResponse> {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  if (!businessId) return NextResponse.json({ error: 'business_id required' }, { status: 400 })
  const m = await resolveMembership(user.id, businessId)
  if (!m) return NextResponse.json({ error: 'Only the owner or a manager can see and change agents.' }, { status: 403 })
  return { userId: user.id, who: m.is_owner ? 'owner' : 'manager' }
}

export type AgentTask = AgentRow & { id: string; business_id: string; enabled: boolean; status: string; last_run_at: string | null; updated_at: string }
export const AGENT_COLUMNS = 'id, business_id, title, task_prompt, schedule, enabled, status, last_run_at, created_at, updated_at, spec'

export async function readAgent(businessId: string, id: string): Promise<AgentTask | null> {
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').select(AGENT_COLUMNS).eq('id', id).eq('business_id', businessId).not('schedule', 'is', null).maybeSingle()
  if (error) throw new Error('agent not read: ' + error.message)
  return data as AgentTask | null
}
