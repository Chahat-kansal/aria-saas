export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { loadSettings, saveSettings, activeStaff } from '@/lib/inbox/store'
import { channelReadiness } from '@/lib/inbox/channels'
import { toE164AU } from '@/lib/phone'

/** INBOX-1 — inbox settings: per-channel auto-reply (all OFF by default), cap, rate, round-robin, channel addresses. */
async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const [settings, staff] = await Promise.all([loadSettings(businessId), activeStaff(businessId)])
  return NextResponse.json({ settings, staff, channels: channelReadiness() })
}

const Put = z.object({
  auto_reply: z.object({ web: z.boolean(), sms: z.boolean(), email: z.boolean(), whatsapp: z.boolean() }).partial().optional(),
  reply_cap: z.number().int().min(1).max(10).optional(),
  account_rate_per_hour: z.number().int().min(1).max(200).optional(),
  round_robin: z.boolean().optional(),
  assignees: z.array(z.string().uuid()).max(50).optional(),
  sms_number: z.string().trim().max(20).nullable().optional(),
  email_address: z.string().trim().email().max(200).nullable().optional().or(z.literal('')),
  wa_phone_number_id: z.string().trim().regex(/^\d{5,25}$/).nullable().optional().or(z.literal('')),
})

async function _PUT(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const v = await validateBody(req, Put)
  if ('error' in v) return v.error
  const d = v.data
  if (d.sms_number) {
    const e = toE164AU(d.sms_number)
    if (!e && !/^\+\d{8,15}$/.test(d.sms_number)) return NextResponse.json({ error: 'That SMS number is not a valid phone number' }, { status: 400 })
    d.sms_number = e ?? d.sms_number
  }
  if (d.assignees?.length) {
    const ids = new Set((await activeStaff(businessId)).map(s => s.id))
    if (d.assignees.some(a => !ids.has(a))) return NextResponse.json({ error: 'Only staff of this business can be in the rotation' }, { status: 400 })
  }
  const settings = await saveSettings(businessId, {
    ...d,
    auto_reply: d.auto_reply as never,
    email_address: d.email_address === '' ? null : d.email_address,
    wa_phone_number_id: d.wa_phone_number_id === '' ? null : d.wa_phone_number_id,
  })
  return NextResponse.json({ settings })
}

export const GET = withBusinessContext('inbox/settings', _GET)
export const PUT = withBusinessContext('inbox/settings', _PUT)
