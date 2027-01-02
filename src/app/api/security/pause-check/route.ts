export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { callModel } from '@/lib/ai/gateway'
import { rateLimit } from '@/lib/security/rate-limit'
import { checkLinks } from '@/lib/security/link-check'
import { domainOfEmail } from '@/lib/security/lookalike-domain'
import {
  AI_SYSTEM_PROMPT, MAX_INPUT_CHARS, auditMetadata, buildAiUserPrompt, parseAiFindings, runPauseCheck,
  type CheckKind,
} from '@/lib/security/pause-check'

// SCAM-QW1 — "Pause before you pay". OWNER-ONLY (withBusinessContext → resolveOwnerBusinessId:
// only the business's owner resolves; a manager gets 400). WATCH-AND-WARN ONLY: nothing is sent to
// anyone, nothing is blocked. The submitted content lives only for this request — the activity log
// gets metadata (kind, length, verdict, signal ids, counts, cost), never the text, links or numbers.
// The model sees the content once, through the gateway (aria_ai_calls row carries no content:
// request_summary is the fixed string below).

const KINDS: CheckKind[] = ['message', 'link', 'phone', 'screenshot_text']

async function _POST(req: Request, _ctx: unknown, { userId, businessId }: BusinessContext) {
  const parsed = await validateOptionalBody(req, z.object({ text: z.unknown(), kind: z.unknown() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { text?: unknown; kind?: unknown } | null
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  const kind: CheckKind = KINDS.includes(body?.kind as CheckKind) ? (body!.kind as CheckKind) : 'message'
  if (!text) return NextResponse.json({ error: 'Paste the message, link or number to check.' }, { status: 400 })
  if (text.length > MAX_INPUT_CHARS) return NextResponse.json({ error: `Too long — paste up to ${MAX_INPUT_CHARS} characters.` }, { status: 413 })

  const rl = await rateLimit(`pause-check:${userId}`, 30, 3600, { failClosed: false })
  if (!rl.allowed) return NextResponse.json({ error: 'Too many checks this hour — try again soon.' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } })

  // The business's own suppliers: "this link imitates YOUR supplier" is a check only Aria can make.
  const { data: sup, error: supErr } = await supabaseAdmin
    .from('pos_suppliers').select('name, email, order_email').eq('business_id', businessId).limit(500)
  if (supErr) console.error('[security/pause-check] supplier read failed', supErr.message)
  const knownDomains: Array<{ name: string; domain: string }> = []
  for (const s of sup ?? []) {
    for (const e of [s.email, s.order_email]) {
      const d = domainOfEmail(e as string | null)
      if (d) knownDomains.push({ name: String(s.name ?? 'your supplier'), domain: d })
    }
  }

  const result = await runPauseCheck({ kind, text }, {
    knownDomains,
    checkLinks: urls => checkLinks(urls),
    async aiReview(k, t) {
      try {
        const fallback = { findings: [] as unknown[] }
        const r = await callModel<{ findings: unknown[] }>({
          businessId, agentKey: 'scam_check', role: 'classify', model: 'haiku',
          systemPrompt: AI_SYSTEM_PROMPT, userPrompt: buildAiUserPrompt(k, t),
          maxTokens: 400, temperature: 0, requestSummary: 'pause_check (content not logged)', timeoutMs: 15_000,
        }, fallback)
        // Unparsed or failed → "unavailable", never an invented empty-but-clean answer.
        if (!r.ok || !r.data || r.data === fallback) return null
        return { findings: parseAiFindings(r.data), cost_cents: Number(r.cost_cents) || 0 }
      } catch (err) {
        console.error('[security/pause-check] model pass failed', err instanceof Error ? err.message : err)
        return null
      }
    },
  })

  const logged = await logAuditEvent(supabaseAdmin, {
    businessId, userId, action: 'security.scam_check', resourceType: 'scam_check',
    request: req, metadata: auditMetadata(kind, text, result),
  })

  return NextResponse.json({ ...result, logged: !logged.error })
}

export const POST = withBusinessContext('security/pause-check', _POST)
