export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { verifyStepupToken } from '@/lib/owner-app/decisions'
import { STEPUP_HEADER } from '@/lib/auth/step-up-header'
import { compileRule, compileGrant } from '@/lib/aria/proactive/policy'
import {
  listRules, listGrants, createOwnerRule, setRuleStatus, createGrant, revokeGrant, applyPolicyToPending,
} from '@/lib/aria/proactive/rules-store'

/**
 * PARITY-12 P1 — the owner's standing rules and scoped approvals.
 *
 *   GET                                           → { rules, grants }
 *   POST { op:'preview', sentence }               → { rule?, grant? } — how Aria reads it, nothing saved
 *   POST { op:'rule', sentence }                  → saves an ACTIVE rule confirmed by this owner
 *   POST { op:'grant', sentence, days?, max_uses? } + step-up → saves a scoped approval
 *   POST { op:'rule_status', id, status }         → active | paused | retired (activating = confirming)
 *   POST { op:'revoke', id }                      → ends a scoped approval now
 *
 * OWNER ONLY (withBusinessContext resolves the caller's OWN business; decision R5). A scoped approval lets
 * Aria approve in the owner's place, so EVERY grant needs a fresh step-up (the same 60-second token the
 * Decisions money approval uses) — not only money ones (the database insists on money; we insist on all).
 */
const Body = z.object({
  op: z.enum(['preview', 'rule', 'grant', 'rule_status', 'revoke']),
  sentence: z.string().max(300).optional(),
  id: z.string().uuid().optional(),
  status: z.enum(['active', 'paused', 'retired']).optional(),
  days: z.number().int().min(1).max(90).optional(),
  max_uses: z.number().int().min(1).max(1000).optional(),
  stepup_token: z.string().optional(),
}).passthrough()

async function _GET(_req: Request, _ctx: unknown, { businessId }: { businessId: string }) {
  const [rules, grants] = await Promise.all([listRules(businessId), listGrants(businessId)])
  return NextResponse.json({ rules, grants })
}

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: { businessId: string; userId: string }) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  const sentence = (b.sentence ?? '').trim()

  if (b.op === 'preview') {
    return NextResponse.json({ rule: sentence ? compileRule(sentence) : null, grant: sentence ? compileGrant(sentence) : null })
  }

  if (b.op === 'rule') {
    const compiled = compileRule(sentence)
    if (!compiled) return NextResponse.json({ error: 'Aria could not read that as a rule. Try “Always ask me before reorders over $300” or “Never send campaigns on Sundays”.' }, { status: 422 })
    const rule = await createOwnerRule({ businessId, userId, sentence, compiled })
    // Apply it straight away to what is already waiting — the owner expects it to hold from now.
    const sweep = await applyPolicyToPending(businessId)
    return NextResponse.json({ rule, sweep }, { status: 201 })
  }

  if (b.op === 'grant') {
    const token = b.stepup_token ?? req.headers.get(STEPUP_HEADER) ?? ''
    let stepped = false
    try { stepped = !!token && verifyStepupToken(token, userId) } catch { stepped = false }
    if (!stepped) return NextResponse.json({ error: 'step_up_required' }, { status: 428 })
    const compiled = compileGrant(sentence)
    if (!compiled) return NextResponse.json({ error: 'Aria needs a kind of work and a dollar cap — e.g. “Approve Bidfood POs under $200 this week”.' }, { status: 422 })
    if (b.days) compiled.days = b.days
    const grant = await createGrant({ businessId, userId, compiled, stepupVerifiedAt: new Date().toISOString(), maxUses: b.max_uses ?? null })
    const sweep = await applyPolicyToPending(businessId)
    return NextResponse.json({ grant, sweep }, { status: 201 })
  }

  if (b.op === 'rule_status') {
    if (!b.id || !b.status) return NextResponse.json({ error: 'id and status are required' }, { status: 400 })
    const rule = await setRuleStatus(businessId, b.id, userId, b.status)
    if (!rule) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ rule })
  }

  if (!b.id) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  const ok = await revokeGrant(businessId, b.id, userId)
  if (!ok) return NextResponse.json({ error: 'Not found or already ended' }, { status: 404 })
  return NextResponse.json({ ok: true })
}

export const GET = withBusinessContext('owner/rules', _GET)
export const POST = withBusinessContext('owner/rules', _POST)
