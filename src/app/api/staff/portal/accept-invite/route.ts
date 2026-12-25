export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'

/**
 * TEAM-8 S1 — a yes to an invite the owner sent, and to nothing else. This used to switch app access on for whoever was signed in and
 * linked to a staff record, so a person the owner had switched off could switch themselves back on. Now it needs an invite that is still
 * open, not run out, sent to this email or to the record this login is linked to. The invite is taken first, in one statement, so it works once.
 */
interface Person { id: string; business_id: string; user_id: string | null; portal_enabled: boolean | null; status: string | null }
interface Invite { id: string; staff_member_id: string; email: string; status: string }
const PERSON = 'id,business_id,user_id,portal_enabled,status', OPEN = ['pending', 'sent']
const ENDED = 'This invite has ended or was already used. Ask your manager to send you a new one.'
const no = (error: string, status: number) => NextResponse.json({ error }, { status })
const broke = (what: string, why: string) => { console.error(`[accept-invite] ${what}:`, why); return no('Your account could not be set up just now. Please open the link again.', 500) }

async function _POST(_req: Request) {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return no('Unauthorized', 401)

  const { data: linked, error: linkedErr } = await supabaseAdmin.from('staff_members').select(PERSON).eq('user_id', user.id).limit(20)
  if (linkedErr) return broke('staff_members read failed', linkedErr.message)
  const mine = (linked ?? []) as Person[]

  // An open invite to a record already linked to this login, or to the email this login has proved is theirs.
  const now = new Date().toISOString(), email = user.email_confirmed_at ? (user.email ?? '').trim().toLowerCase() : ''
  const open = () => supabaseAdmin.from('staff_invites').select('id,staff_member_id,email,status').in('status', OPEN).gt('expires_at', now).order('created_at', { ascending: false }).limit(20)
  const [byRecord, byEmail] = await Promise.all([
    mine.length ? open().in('staff_member_id', mine.map(m => m.id)) : Promise.resolve({ data: [], error: null }),
    email ? open().ilike('email', email.replace(/[\\%_]/g, '\\$&')) : Promise.resolve({ data: [], error: null }),
  ])
  for (const q of [byRecord, byEmail]) if (q.error) return broke('staff_invites read failed', q.error.message)
  const invites = [...((byRecord.data ?? []) as Invite[]), ...((byEmail.data ?? []) as Invite[]).filter(i => i.email.trim().toLowerCase() === email)]

  for (const invite of invites) {
    const { data, error } = await supabaseAdmin.from('staff_members').select(PERSON).eq('id', invite.staff_member_id).maybeSingle()
    if (error) return broke('staff_members read failed', error.message)
    const person = data as Person | null
    // Someone who has left, or whose record now belongs to another login by an invite this email did not get, is not let in.
    if (!person || person.status !== 'active' || (person.user_id && person.user_id !== user.id && invite.email.trim().toLowerCase() !== email)) continue

    const { data: took, error: takeErr } = await supabaseAdmin.from('staff_invites').update({ status: 'accepted', accepted_at: now }).eq('id', invite.id).in('status', OPEN).gt('expires_at', now).select('id')
    if (takeErr) return broke('staff_invites update failed', takeErr.message)
    if (!took?.length) continue

    const { data: on, error: onErr } = await supabaseAdmin.from('staff_members').update({ user_id: user.id, portal_enabled: true }).eq('id', person.id).eq('status', 'active').select('id')
    if (onErr || !on?.length) {
      const { error: back } = await supabaseAdmin.from('staff_invites').update({ status: invite.status, accepted_at: null }).eq('id', invite.id)
      if (back) console.error('[accept-invite] the invite could not be put back:', back.message)
      return broke('staff_members update failed', onErr?.message ?? 'no row changed')
    }
    // Any other open invite for the same person has done its job. Left open, it could be used again after the owner switched them off.
    const { error: restErr } = await supabaseAdmin.from('staff_invites').update({ status: 'expired' }).eq('staff_member_id', person.id).in('status', OPEN)
    if (restErr) return broke('older invites could not be closed', restErr.message)
    return NextResponse.json({ ok: true, was_already_enabled: person.portal_enabled === true })
  }

  // A sign-in link to someone who is already in. Nothing is written.
  if (mine.some(m => m.portal_enabled && m.status === 'active')) return NextResponse.json({ ok: true, was_already_enabled: true })
  return no(ENDED, 403)
}

export const POST = withErrorCapture('staff/portal/accept-invite', _POST)
