export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { readPrivacySettings, incognitoPurgeAfter, PRIVACY_DEFAULTS } from '@/lib/aria/privacy/settings'

/**
 * PARITY-FEAT-1 P2 (parity A14) — START A PRIVATE CHAT.
 *
 * Creates the thread row FIRST, flagged incognito with its purge date, and returns its id; the Ask
 * surface then sends the first question with that id. Doing it in this order is what lets every
 * turn of the chat — the first one included — know it is private before anything is written
 * (the ask route marks the turn private from this row; see lib/aria/privacy/turn-scope.ts).
 *
 * The database enforces the rest: an incognito row cannot exist without a purge date within 30 days
 * (aria_conversations_incognito_needs_purge), and aria_purge_expired_incognito() deletes it on time
 * (nightly, h17 dispatcher), logging only its id.
 */
async function _POST(_req: Request, _ctx: unknown, { businessId: bid, userId }: BusinessContext) {
  const settings = await readPrivacySettings(bid)
  // An unreadable setting falls back to the default keep-period (30 days) — the database ceiling.
  const days = settings.readable ? settings.incognitoRetentionDays : PRIVACY_DEFAULTS.incognitoRetentionDays
  const now = new Date()
  const purgeAfter = incognitoPurgeAfter(now, days)
  const { data, error } = await supabaseAdmin
    .from('aria_conversations')
    .insert({
      business_id: bid,
      user_id: userId,
      title: 'Private chat',
      messages: [],
      message_count: 0,
      last_message_at: now.toISOString(),
      is_incognito: true,
      purge_after: purgeAfter,
    })
    .select('id, purge_after')
    .maybeSingle()
  if (error || !data) {
    console.error('[ask/private] create failed:', error?.message ?? 'no row')
    return NextResponse.json({ error: 'A private chat could not be started. Nothing was sent.' }, { status: 500 })
  }
  return NextResponse.json({ conversation_id: data.id, purge_after: data.purge_after, retention_days: days })
}

export const POST = withBusinessContext('aria/ask/private', _POST)
