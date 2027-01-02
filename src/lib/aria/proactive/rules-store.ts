import { supabaseAdmin } from '@/lib/supabase-admin'
import { createHouseRule, retireHouseRule } from '@/lib/aria/house-rules'
import { originsOf, type RuleOrigin } from '@/lib/aria/rule-origin'
import { businessNow, resolveTimezone } from '@/lib/date-au'
import {
  evaluateGate, gateActionFromRow, ASK_ACTION_DOMAIN,
  type StandingRule, type ApprovalGrant, type CompiledRule, type CompiledGrant, type GateContext, type GateDecision,
} from './policy'

/**
 * PARITY-12 P1 — STANDING RULES + SCOPED APPROVALS, THE DATABASE HALF.
 *
 * Tables (ddl-pack 10, live): aria_standing_rules · aria_rule_firings · aria_approval_grants ·
 * aria_approval_grant_uses. RLS gives the owner SELECT only; every write is here, on supabaseAdmin, behind
 * an owner-verified route (api/owner/rules). Money grants need a step-up the route verifies.
 *
 * WHAT THE SWEEP DOES TO A PENDING DECISION — and nothing more:
 *   blocked          → status 'dismissed' (the owner's own deny rule; soft, the row stays) + firing 'blocked'
 *   held             → untouched (it already waits for the owner) + firing 'held_for_approval'
 *   approve_by_grant → status 'approved', resolved_by = the GRANTING owner, + an append-only grant use
 *                      (UNIQUE per action: a second sweep cannot spend the grant twice)
 * 'approved' is exactly what the owner's own tap writes (api/owner/decisions). Nothing executes here —
 * whatever runs approved decisions today is the only executor ("nothing executes beyond existing gated
 * executors").
 */

const RULE_COLS = 'id, effect, domains, action_kinds, max_amount_cents, scope, status, confirmed_by, valid_from, expires_at, memory_id, proposed_by, fire_count, last_fired_at, created_at'
const GRANT_COLS = 'id, label, domain, action_kinds, scope, per_action_cap_cents, total_cap_cents, max_uses, granted_by, stepup_verified_at, valid_from, expires_at, revoked_at, created_at'

export interface RuleRow extends StandingRule { memory_id: string | null; proposed_by: string; fire_count: number; last_fired_at: string | null; created_at: string; sentence?: string | null; /** S1-2 — the chat it came from, or how else it got here. */ origin?: RuleOrigin | null }
export interface GrantRow extends ApprovalGrant { created_at: string; used_cents?: number; used_count?: number }

export async function listRules(businessId: string): Promise<RuleRow[]> {
  const { data, error } = await supabaseAdmin.from('aria_standing_rules').select(RULE_COLS)
    .eq('business_id', businessId).neq('status', 'retired').order('created_at', { ascending: false })
  if (error) throw new Error('rules read failed: ' + error.message)
  const rows = (data ?? []) as unknown as RuleRow[]
  const memIds = rows.map(r => r.memory_id).filter((x): x is string => !!x)
  if (memIds.length) {
    const { data: mem, error: memErr } = await supabaseAdmin.from('aria_business_memory').select('id, content').in('id', memIds)
    if (memErr) throw new Error('rule wording read failed: ' + memErr.message)
    const byId = new Map((mem ?? []).map(m => [m.id as string, m.content as string]))
    // S1-2 — where it came from is extra: a rule is still listed when that cannot be read.
    const from = await originsOf(businessId, memIds).catch((e: Error) => { console.error('[rules]', e.message); return {} as Record<string, RuleOrigin> })
    for (const r of rows) { r.sentence = r.memory_id ? byId.get(r.memory_id) ?? null : null; r.origin = r.memory_id ? from[r.memory_id] ?? null : null }
  }
  return rows
}

export async function listGrants(businessId: string, includeEnded = false): Promise<GrantRow[]> {
  let q = supabaseAdmin.from('aria_approval_grants').select(GRANT_COLS).eq('business_id', businessId)
  if (!includeEnded) q = q.is('revoked_at', null).gt('expires_at', new Date().toISOString())
  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw new Error('grants read failed: ' + error.message)
  const grants = (data ?? []) as unknown as GrantRow[]
  if (grants.length) {
    const usage = await grantUsage(businessId, grants.map(g => g.id))
    for (const g of grants) { g.used_cents = usage.usedCents[g.id] ?? 0; g.used_count = usage.usedCount[g.id] ?? 0 }
  }
  return grants
}

async function grantUsage(businessId: string, grantIds: string[]): Promise<{ usedCents: Record<string, number>; usedCount: Record<string, number> }> {
  const usedCents: Record<string, number> = {}
  const usedCount: Record<string, number> = {}
  if (grantIds.length === 0) return { usedCents, usedCount }
  const { data, error } = await supabaseAdmin.from('aria_approval_grant_uses').select('grant_id, amount_cents')
    .eq('business_id', businessId).in('grant_id', grantIds)
  if (error) throw new Error('grant usage read failed: ' + error.message)
  for (const u of data ?? []) {
    const id = u.grant_id as string
    usedCents[id] = (usedCents[id] ?? 0) + Number(u.amount_cents ?? 0)
    usedCount[id] = (usedCount[id] ?? 0) + 1
  }
  return { usedCents, usedCount }
}

/**
 * The OWNER states a rule. Their words go to house rules (so every lane's prompt reads them); the compiled
 * form goes to aria_standing_rules, ACTIVE and confirmed by them — they typed it and pressed Save.
 */
export async function createOwnerRule(args: { businessId: string; userId: string; sentence: string; compiled: CompiledRule }): Promise<RuleRow> {
  const mem = await createHouseRule({ businessId: args.businessId, content: args.sentence, topic: 'standing_rule', sourceType: 'owner_stated' })
  if (!mem.ok) throw new Error(mem.error)
  const now = new Date().toISOString()
  const { data, error } = await supabaseAdmin.from('aria_standing_rules').insert({
    business_id: args.businessId, memory_id: mem.id, effect: args.compiled.effect,
    domains: args.compiled.domains, action_kinds: args.compiled.action_kinds,
    max_amount_cents: args.compiled.max_amount_cents, scope: args.compiled.scope,
    status: 'active', proposed_by: 'owner', confirmed_by: args.userId, confirmed_at: now,
  }).select(RULE_COLS).maybeSingle()
  if (error || !data) {
    // The compiled rule did not save — retire the wording too, so a sentence never claims a rule that is not enforced.
    await retireHouseRule(args.businessId, mem.id)
    throw new Error('rule save failed: ' + (error?.message ?? 'no row'))
  }
  return { ...(data as unknown as RuleRow), sentence: args.sentence }
}

/** Aria PROPOSES a rule (status 'proposed'). It cannot activate it — only confirmRule() can. */
export async function proposeRule(args: { businessId: string; compiled: CompiledRule }): Promise<RuleRow> {
  const { data, error } = await supabaseAdmin.from('aria_standing_rules').insert({
    business_id: args.businessId, effect: args.compiled.effect, domains: args.compiled.domains,
    action_kinds: args.compiled.action_kinds, max_amount_cents: args.compiled.max_amount_cents,
    scope: args.compiled.scope, status: 'proposed', proposed_by: 'aria',
  }).select(RULE_COLS).maybeSingle()
  if (error || !data) throw new Error('rule proposal failed: ' + (error?.message ?? 'no row'))
  return data as unknown as RuleRow
}

export async function setRuleStatus(businessId: string, ruleId: string, userId: string, status: 'active' | 'paused' | 'retired'): Promise<RuleRow | null> {
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { status, updated_at: now }
  if (status === 'active') { patch.confirmed_by = userId; patch.confirmed_at = now }
  const { data, error } = await supabaseAdmin.from('aria_standing_rules').update(patch)
    .eq('id', ruleId).eq('business_id', businessId).select(RULE_COLS).maybeSingle()
  if (error) throw new Error('rule update failed: ' + error.message)
  const row = data as unknown as RuleRow | null
  if (row && status === 'retired' && row.memory_id) await retireHouseRule(businessId, row.memory_id)
  return row
}

export async function createGrant(args: { businessId: string; userId: string; compiled: CompiledGrant; stepupVerifiedAt: string | null; maxUses?: number | null }): Promise<GrantRow> {
  if (args.compiled.domain === 'money' && !args.stepupVerifiedAt) throw new Error('step_up_required')
  const from = new Date()
  const until = new Date(from.getTime() + Math.min(90, Math.max(1, args.compiled.days)) * 86_400_000 - 60_000)
  const { data, error } = await supabaseAdmin.from('aria_approval_grants').insert({
    business_id: args.businessId, label: args.compiled.label, domain: args.compiled.domain,
    action_kinds: args.compiled.action_kinds, scope: args.compiled.scope,
    per_action_cap_cents: args.compiled.per_action_cap_cents, total_cap_cents: args.compiled.total_cap_cents,
    max_uses: args.maxUses ?? null, granted_by: args.userId, stepup_verified_at: args.stepupVerifiedAt,
    valid_from: from.toISOString(), expires_at: until.toISOString(),
  }).select(GRANT_COLS).maybeSingle()
  if (error || !data) throw new Error('grant save failed: ' + (error?.message ?? 'no row'))
  return data as unknown as GrantRow
}

export async function revokeGrant(businessId: string, grantId: string, userId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('aria_approval_grants')
    .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
    .eq('id', grantId).eq('business_id', businessId).is('revoked_at', null).select('id').maybeSingle()
  if (error) throw new Error('grant revoke failed: ' + error.message)
  return !!data
}

async function venueWeekday(businessId: string, now: Date): Promise<number> {
  const { data, error } = await supabaseAdmin.from('businesses').select('timezone').eq('id', businessId).maybeSingle()
  if (error) console.error('[proactive/rules] timezone read failed (default zone used):', error.message)
  const tz = resolveTimezone(null, (data?.timezone as string | null) ?? null)
  const short = businessNow(tz, now).dayShort.slice(0, 3).toLowerCase()
  return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(short)
}

async function recordFiring(businessId: string, ruleId: string, actionId: string | null, outcome: 'blocked' | 'held_for_approval' | 'allowed' | 'card_suppressed'): Promise<void> {
  const { error } = await supabaseAdmin.from('aria_rule_firings').insert({ business_id: businessId, rule_id: ruleId, autopilot_action_id: actionId, outcome })
  if (error) { console.error('[proactive/rules] firing insert failed:', error.message); return }
  const { data: r, error: rErr } = await supabaseAdmin.from('aria_standing_rules').select('fire_count').eq('id', ruleId).maybeSingle()
  if (rErr) console.error('[proactive/rules] fire_count read failed:', rErr.message)
  const { error: upErr } = await supabaseAdmin.from('aria_standing_rules')
    .update({ fire_count: Number(r?.fire_count ?? 0) + 1, last_fired_at: new Date().toISOString() }).eq('id', ruleId)
  if (upErr) console.error('[proactive/rules] fire_count update failed:', upErr.message)
}

export interface PolicySweepResult { scanned: number; blocked: number; held: number; approved_by_grant: number; errors: string[] }

/**
 * Apply the owner's rules and grants to decisions that are WAITING. Bounded to the last 7 days so the
 * historical backlog is not swept (forward-only). Idempotent: a held/blocked action is recorded once
 * (we skip actions that already have a firing for that rule), and a grant use is UNIQUE per action.
 */
export async function applyPolicyToPending(businessId: string, now = new Date()): Promise<PolicySweepResult> {
  const out: PolicySweepResult = { scanned: 0, blocked: 0, held: 0, approved_by_grant: 0, errors: [] }
  const [rules, grants] = await Promise.all([listRules(businessId), listGrants(businessId)])
  if (!rules.some(r => r.status === 'active') && grants.length === 0) return out

  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString()
  const { data: pending, error } = await supabaseAdmin.from('aria_autopilot_actions')
    .select('id, domain, kind, action_type, agent_type, amount_cents, outlet_id, action_data, requires_stepup, created_at')
    .eq('business_id', businessId).eq('status', 'pending').gte('created_at', since).limit(200)
  if (error) { out.errors.push('pending read: ' + error.message); return out }
  const rows = (pending ?? []) as Array<Record<string, unknown>>
  out.scanned = rows.length
  if (rows.length === 0) return out

  const { data: fired, error: firedErr } = await supabaseAdmin.from('aria_rule_firings').select('rule_id, autopilot_action_id')
    .eq('business_id', businessId).in('autopilot_action_id', rows.map(r => r.id as string))
  if (firedErr) { out.errors.push('firings read: ' + firedErr.message); return out }
  const already = new Set((fired ?? []).map(f => f.rule_id + ':' + f.autopilot_action_id))

  const usage = await grantUsage(businessId, grants.map(g => g.id))
  const ctx: GateContext = { now, venueWeekday: await venueWeekday(businessId, now), usedCents: usage.usedCents, usedCount: usage.usedCount }

  for (const row of rows) {
    const id = row.id as string
    const d: GateDecision = evaluateGate(gateActionFromRow(row), rules, grants, ctx)
    if (d.decision === 'blocked') {
      if (already.has(d.rule_id + ':' + id)) continue
      const { error: e } = await supabaseAdmin.from('aria_autopilot_actions')
        .update({ status: 'dismissed', resolved_at: now.toISOString(), outcome_note: 'Blocked by your standing rule.' })
        .eq('id', id).eq('business_id', businessId).eq('status', 'pending')
      if (e) { out.errors.push('block ' + id + ': ' + e.message); continue }
      await recordFiring(businessId, d.rule_id, id, 'blocked'); out.blocked++
    } else if (d.decision === 'held_for_approval') {
      if (already.has(d.rule_id + ':' + id)) continue
      await recordFiring(businessId, d.rule_id, id, 'held_for_approval'); out.held++
    } else if (d.decision === 'approve_by_grant') {
      const g = grants.find(x => x.id === d.grant_id)!
      const amount = Number(row.amount_cents)
      // Claim the grant FIRST (UNIQUE per action, append-only). Losing that race = another sweep did it.
      const { error: useErr } = await supabaseAdmin.from('aria_approval_grant_uses')
        .insert({ business_id: businessId, grant_id: g.id, autopilot_action_id: id, amount_cents: amount })
      if (useErr) { if (!/duplicate|23505/.test(useErr.message + (useErr as { code?: string }).code)) out.errors.push('grant use ' + id + ': ' + useErr.message); continue }
      const { error: apErr } = await supabaseAdmin.from('aria_autopilot_actions')
        .update({ status: 'approved', approved_at: now.toISOString(), resolved_at: now.toISOString(), resolved_by: g.granted_by, outcome_note: d.reason })
        .eq('id', id).eq('business_id', businessId).eq('status', 'pending')
      if (apErr) { out.errors.push('grant approve ' + id + ': ' + apErr.message); continue }
      ctx.usedCents[g.id] = (ctx.usedCents[g.id] ?? 0) + amount
      ctx.usedCount[g.id] = (ctx.usedCount[g.id] ?? 0) + 1
      out.approved_by_grant++
    }
  }
  return out
}

/**
 * THE CHOKEPOINT CHECK for Ask Aria's own actions (action-executor.ts). Only a DENY rule refuses here —
 * every Ask action is already owner-confirmed, so "ask first" is satisfied by the confirm itself.
 * Fails OPEN on a read error (logged): a broken rules read must not freeze the owner's own confirmed edit,
 * and every other lock in the executor still applies.
 */
export async function denyRuleFor(businessId: string, actionType: string, amountCents: number | null = null): Promise<{ rule_id: string; reason: string } | null> {
  const { data, error } = await supabaseAdmin.from('aria_standing_rules').select(RULE_COLS)
    .eq('business_id', businessId).eq('status', 'active').eq('effect', 'deny')
  if (error) { console.error('[proactive/rules] deny read failed (open):', error.message); return null }
  const rules = (data ?? []) as unknown as StandingRule[]
  if (rules.length === 0) return null
  const now = new Date()
  const d = evaluateGate(
    { domain: ASK_ACTION_DOMAIN[actionType] ?? null, kinds: [actionType], amount_cents: amountCents },
    rules, [], { now, venueWeekday: await venueWeekday(businessId, now), usedCents: {}, usedCount: {} },
  )
  if (d.decision !== 'blocked') return null
  await recordFiring(businessId, d.rule_id, null, 'blocked')
  return { rule_id: d.rule_id, reason: d.reason }
}
