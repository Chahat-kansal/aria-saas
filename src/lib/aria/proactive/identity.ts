import { normalisePhone } from '@/lib/phone'
import type { ChannelPrefs } from './channels'

/**
 * PARITY-12 P4 — WHO IS THE OWNER, by channel. Pure (no database), so the eval runs the real rule.
 * See inbound.ts for what "verified" means on each channel.
 */
export type InboundChannel = 'sms' | 'email' | 'whatsapp'

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

/** Pure: does this sender match this owner's linked identity for the channel? */
export function senderMatches(channel: InboundChannel, from: string, prefs: Pick<ChannelPrefs, 'sms' | 'whatsapp'>, ownerEmail: string | null, authenticated = false): boolean {
  if (channel === 'email') {
    const f = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase()
    return authenticated && !!ownerEmail && !!f && f === ownerEmail.trim().toLowerCase()
  }
  const linked = prefs[channel]
  if (!linked.verified_at || !linked.phone) return false
  const a = digits(normalisePhone(from) ?? from), b = digits(linked.phone)
  return a.length >= 8 && a === b
}

