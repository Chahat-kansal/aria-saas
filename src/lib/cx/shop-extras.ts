/**
 * MS-GUEST (M97d, M97f, M97g) — three small things in the shop's own app: this week's challenge, bringing a friend, and other shops nearby.
 * Everything comes from what the owner already set: a switch that is off, or a read that failed, shows nothing. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { publicOrigin } from '@/lib/public/site-url'
import { mayBeShown } from '@/lib/loyalty/challenge-items'
import { evaluateChallenges, generateChallengesForMember } from '@/lib/loyalty/challenges'
import { getOrCreateReferralCode, readReferralConfig, referralUrl } from '@/lib/loyalty/referrals'
import { nearTo, type NearbyShop, type Place, type WeekChallenge } from './extras'

const WEEK = 7 * 86400000
interface Row { id: string; title: string; description: string | null; target_item: string | null; target_count: number; progress: number; reward_points: number; status: string; starts_at: string | null; expires_at: string | null }

async function challengeRule(bid: string): Promise<{ on: boolean; reward: number }> {
  const { data, error } = await supabaseAdmin.from('pos_loyalty_config').select('program_enabled, challenges_enabled, challenge_reward_points').eq('business_id', bid).maybeSingle()
  if (error) console.error('[cx-extras] challenge setting unread:', error.message)
  return { on: !error && data?.challenges_enabled === true && data.program_enabled !== false, reward: Number(data?.challenge_reward_points ?? 50) || 50 }
}
async function rowsOf(bid: string, customerId: string): Promise<Row[] | null> {
  const { data, error } = await supabaseAdmin.from('loyalty_challenges').select('id, title, description, target_item, target_count, progress, reward_points, status, starts_at, expires_at')
    .eq('business_id', bid).eq('customer_id', customerId).order('created_at', { ascending: false }).limit(12)
  if (error) { console.error('[cx-extras] challenges unread:', error.message); return null }
  return mayBeShown(bid, (data ?? []) as Row[])
}
/** Still running: a finished week keeps its 'active' mark until the next sale, so the date decides. */
const running = (rows: Row[], now: number): WeekChallenge[] => rows.filter(r => r.status === 'active' && (!r.expires_at || Date.parse(r.expires_at) > now))
  .map(r => ({ id: r.id, title: r.title, target: Number(r.target_count) || 0, progress: Number(r.progress) || 0, points: Number(r.reward_points) || 0, ends: r.expires_at }))

/** What is running for this person now. A read and nothing more. */
export async function weekChallenges(bid: string, customerId: string, now = Date.now()): Promise<WeekChallenge[]> {
  const [rule, rows] = await Promise.all([challengeRule(bid), rowsOf(bid, customerId)])
  return rule.on && rows ? running(rows, now) : []
}
/** The same, brought up to date from real sales, and made when this person has had none for a week. At most one set a week, so at most one small model call. */
export async function refreshChallenges(bid: string, customerId: string, identityId: string | null, now = Date.now()): Promise<WeekChallenge[]> {
  const rule = await challengeRule(bid)
  if (!rule.on) return []
  await evaluateChallenges(customerId, bid)
  const rows = await rowsOf(bid, customerId)
  if (!rows) return []
  const live = running(rows, now)
  if (live.length || rows.some(r => r.starts_at && Date.parse(r.starts_at) > now - WEEK)) return live
  await generateChallengesForMember(customerId, bid, identityId, rule.reward)
  return running((await rowsOf(bid, customerId)) ?? [], now)
}

export interface Invite { url: string; you: number; friend: number }
/** The member's own link (the one on the loyalty page), or null when the owner has referrals off. */
export async function inviteFor(bid: string, customer: { id: string; name: string | null }): Promise<Invite | null> {
  const cfg = await readReferralConfig(bid)
  if (!cfg.enabled) return null
  const code = await getOrCreateReferralCode(customer.id, customer.name)
  return code ? { url: referralUrl(publicOrigin(), bid, code), you: cfg.referrer, friend: cfg.referee } : null
}

/** Shops near this one. Both have to have chosen to be listed (Customer app, "Shops nearby"), so nobody is shown a neighbour they did not agree to. */
export async function nearbyShops(bid: string): Promise<NearbyShop[]> {
  const { data: listed, error } = await supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', 'cx_app').eq('config->nearby->>on', 'true').order('business_id').limit(1000)
  if (error) { console.error('[cx-extras] listed shops unread:', error.message); return [] }
  const ids = (listed ?? []).map(r => String(r.business_id))
  if (!ids.includes(bid) || ids.length < 2) return []
  const { data, error: bizErr } = await supabaseAdmin.from('businesses').select('id, name, slug, suburb, city, postcode, lat, lng, logo_url').in('id', ids).eq('is_active', true).limit(1000)
  if (bizErr) { console.error('[cx-extras] shops unread:', bizErr.message); return [] }
  const shops = (data ?? []) as unknown as Place[], here = shops.find(s => s.id === bid)
  return here ? nearTo(here, shops) : []
}
