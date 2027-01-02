export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { answerRuleDraft, readRuleDrafts } from '@/lib/aria/rule-drafts-load'

/** S3-2 — GET → house rules drafted from the till. POST { key, yes, words? } → the owner's answer. The owner only: a house rule binds everything Aria does. */
const Body = z.object({ key: z.string().min(1).max(200), yes: z.boolean(), words: z.string().max(500).nullish() })
export const GET = withBusinessContext('aria/rule-drafts', async (_q, _c, { businessId }) => NextResponse.json({ drafts: await readRuleDrafts(businessId) }))
export const POST = withBusinessContext('aria/rule-drafts', async (req, _c, { businessId }) => {
  const b = await validateBody(req, Body); if ('error' in b) return b.error
  const r = await answerRuleDraft(businessId, b.data.key, b.data.yes, b.data.words ?? null)
  return NextResponse.json(r.ok ? { ok: true } : { error: r.error }, { status: r.status })
})
