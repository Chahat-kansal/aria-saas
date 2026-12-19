export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { parseBody } from '@/lib/api/validate'

// M21 — the typed deletion confirmation. A bad body gets the handler's own confirmation-required reply.
const AccountDeleteBody = z.object({
  confirm: z.string().nullish(),
}).passthrough()

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bodyParsed = await parseBody(req, AccountDeleteBody)
  const body = bodyParsed.ok ? bodyParsed.data : {}
  if (!bodyParsed.ok || body.confirm !== 'DELETE MY DATA') {
    return NextResponse.json({ error: 'Confirmation required: send { confirm: "DELETE MY DATA" }' }, { status: 400 })
  }

  // DELETE-RIGHTS-FIX: purge through the sanctioned SECURITY DEFINER path. purge_account_data()
  // derives the owner from auth.uid() (the verified session above), sets a transaction-local flag
  // that protect_critical_data honours, then removes only the caller's OWN business data across the
  // guarded tables — atomically and FK-safe (children before parents). Called via the user-scoped
  // client so auth.uid() resolves; it can never touch another owner's data. Replaces the prior
  // per-table service-role deletes, which the hard-delete guard blocked at the first guarded table.
  const { data: deletedIds, error: purgeErr } = await supabase.rpc('purge_account_data')
  if (purgeErr) {
    return NextResponse.json({ error: 'Failed to delete account data: ' + purgeErr.message }, { status: 500 })
  }
  const businessIds = (deletedIds as string[] | null) ?? []

  // SEC-4 Part 5 — record the deletion (business_id null so the audit row survives the cascade)
  // FIX-SWEEP-A P8 (RULE 7) — CHECK ONLY. Nothing about WHAT is deleted changed; the two writes below
  // now have their errors read instead of discarded.
  const { error: auditErr } = await supabaseAdmin.from('deletion_audit_log').insert({
    table_name: 'businesses',
    row_id: null,
    action: 'account_delete',
    old_data: { user_id: user.id, email: user.email ?? null, business_ids: businessIds },
    performed_by: user.id,
    business_id: null,
    reason: 'owner_requested_account_deletion',
    performed_at: new Date().toISOString(),
  })
  if (auditErr) console.error('[account/delete] deletion audit row NOT written for user', user.id, auditErr.message)

  // This used to report { deleted: true } even when the login itself was not removed, leaving an
  // account that can still sign in to nothing. The data purge above has already happened; say so,
  // and a retry (same request) is safe — the purge finds nothing left and the login removal is retried.
  const { error: authDelErr } = await supabaseAdmin.auth.admin.deleteUser(user.id)
  if (authDelErr) {
    console.error('[account/delete] auth user NOT removed for', user.id, authDelErr.message)
    return NextResponse.json({
      error: 'Your business data was deleted, but your login could not be removed. Please try again, or contact support.',
      data_deleted: true,
    }, { status: 500 })
  }

  return NextResponse.json({ deleted: true })
}

export const DELETE = withErrorCapture('account/delete', _DELETE)
// SEC-4 — also expose as POST per spec (same confirmation-gated handler)
export const POST = withErrorCapture('account/delete', _DELETE)
