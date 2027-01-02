export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { limit } from '@/lib/rate-limit'
import { loadPrefs, savePrefs, channelStatus, startPhoneVerify, finishPhoneVerify, ownerEmailFor, type ChannelPrefs } from '@/lib/aria/proactive/channels'

/**
 * PARITY-12 P3 — how Aria reaches the owner.
 *   GET  → { prefs (codes and pending hashes stripped), connected: { push, email, sms, whatsapp }, inbound }
 *   POST { op:'save', prefs:{…} }            → per-channel on/off, quiet hours, brief hour, recap day/hour
 *   POST { op:'verify_start', channel, phone } → sends a 6-digit code (ClickSend SMS / WhatsApp), 3 per 15 min
 *   POST { op:'verify_finish', code }          → links the number; the owner can now text Aria from it
 *   POST { op:'unlink', channel }              → forgets the number for that channel
 * OWNER ONLY (withBusinessContext). Saving the first time is what opts the owner in to the proactive tick.
 */
const hour = z.number().int().min(0).max(23)
const Body = z.object({
  op: z.enum(['save', 'verify_start', 'verify_finish', 'unlink']),
  prefs: z.object({
    push: z.object({ on: z.boolean() }).partial().optional(),
    email: z.object({ on: z.boolean() }).partial().optional(),
    sms: z.object({ on: z.boolean() }).partial().optional(),
    whatsapp: z.object({ on: z.boolean() }).partial().optional(),
    quiet: z.object({ start: hour, end: hour }).partial().optional(),
    brief: z.object({ on: z.boolean(), hour }).partial().optional(),
    nudges: z.object({ on: z.boolean() }).partial().optional(),
    a_day: z.number().int().min(0).max(20).optional(),
    approve_links: z.object({ on: z.boolean() }).partial().optional(),
    recap: z.object({ on: z.boolean(), weekday: z.number().int().min(0).max(6), hour }).partial().optional(),
  }).passthrough().optional(),
  channel: z.enum(['sms', 'whatsapp']).optional(),
  phone: z.string().max(30).optional(),
  code: z.string().max(10).optional(),
}).passthrough()

function publicPrefs(p: ChannelPrefs) {
  const { codes: _c, pending_verify, threads: _t, ...rest } = p
  void _c; void _t
  return { ...rest, verifying: pending_verify ? { channel: pending_verify.ch, phone_last3: pending_verify.phone.slice(-3) } : null }
}

async function _GET(_req: Request, _ctx: unknown, { businessId }: { businessId: string }) {
  const prefs = await loadPrefs(businessId)
  return NextResponse.json({
    prefs: publicPrefs(prefs),
    connected: channelStatus(),
    inbound: {
      sms: !!process.env.CLICKSEND_INBOUND_SECRET || !!process.env.CRON_SECRET,
      email: !!process.env.RESEND_WEBHOOK_SECRET && !!process.env.ARIA_INBOUND_EMAIL_ADDRESS,
      email_address: process.env.ARIA_INBOUND_EMAIL_ADDRESS ?? null,
      whatsapp: !!process.env.WHATSAPP_INBOUND_SECRET && !!process.env.WHATSAPP_PROVIDER,
    },
  })
}

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: { businessId: string; userId: string }) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data

  if (b.op === 'save') {
    const cur = await loadPrefs(businessId)
    const p = b.prefs ?? {}
    const next: ChannelPrefs = {
      ...cur,
      push: { on: p.push?.on ?? cur.push.on },
      email: { on: p.email?.on ?? cur.email.on },
      // A phone channel can only be ON once its number is verified.
      sms: { ...cur.sms, on: (p.sms?.on ?? cur.sms.on) && !!cur.sms.verified_at },
      whatsapp: { ...cur.whatsapp, on: (p.whatsapp?.on ?? cur.whatsapp.on) && !!cur.whatsapp.verified_at },
      quiet: { start: p.quiet?.start ?? cur.quiet.start, end: p.quiet?.end ?? cur.quiet.end },
      brief: { on: p.brief?.on ?? cur.brief.on, hour: p.brief?.hour ?? cur.brief.hour },
      nudges: { on: p.nudges?.on ?? cur.nudges.on },
      a_day: p.a_day ?? cur.a_day,
      approve_links: { on: p.approve_links?.on ?? cur.approve_links.on },
      recap: { on: p.recap?.on ?? cur.recap.on, weekday: p.recap?.weekday ?? cur.recap.weekday, hour: p.recap?.hour ?? cur.recap.hour },
      // The address inbound email must come FROM: the owner's own sign-in email, read from their session's
      // user — never typed, so nobody can register someone else's address.
      owner_email: (await ownerEmailFor(businessId, userId)) ?? cur.owner_email,
    }
    await savePrefs(businessId, next)
    return NextResponse.json({ prefs: publicPrefs(next), connected: channelStatus() })
  }

  if (b.op === 'verify_start') {
    if (!b.channel || !b.phone) return NextResponse.json({ error: 'channel and phone are required' }, { status: 400 })
    const rl = await limit('owner:verify:' + businessId, { requests: 3, window: '15 m', whenDown: 'refuse' })
    if (!rl.ok) return NextResponse.json({ error: 'Too many codes — wait a few minutes.' }, { status: 429 })
    const r = await startPhoneVerify(businessId, b.channel, b.phone)
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 400 })
  }

  if (b.op === 'verify_finish') {
    if (!b.code) return NextResponse.json({ error: 'code is required' }, { status: 400 })
    const r = await finishPhoneVerify(businessId, b.code)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
    return NextResponse.json({ ok: true, prefs: publicPrefs(await loadPrefs(businessId)) })
  }

  if (!b.channel) return NextResponse.json({ error: 'channel is required' }, { status: 400 })
  const cur = await loadPrefs(businessId)
  cur[b.channel] = { on: false, phone: null, verified_at: null }
  await savePrefs(businessId, cur)
  return NextResponse.json({ ok: true, prefs: publicPrefs(cur) })
}

export const GET = withBusinessContext('owner/channels', _GET)
export const POST = withBusinessContext('owner/channels', _POST)
