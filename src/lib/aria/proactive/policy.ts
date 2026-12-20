/**
 * PARITY-12 P1 — STANDING RULES + SCOPED APPROVALS, THE PURE HALF.
 *
 * The owner's sentence ("always ask before reorders over $300") already has a home —
 * `aria_business_memory kind='house_rule'` (house-rules.ts). What was missing is the COMPILED form an
 * action gate can check (`aria_standing_rules`) and the "approve once for a bounded scope" grant
 * (`aria_approval_grants`, ddl-pack 10, applied live and verified 21 Dec 2026). This file is the
 * decision procedure. It reads nothing and writes nothing, so every branch is unit-testable.
 *
 * THE SEMANTICS (stated in the DDL header, implemented here, pinned by policy.test.ts):
 *   1. DENY before anything. A matching active deny rule blocks the action.
 *   2. REQUIRE_APPROVAL next. A matching rule holds the action for the owner — no grant may approve it.
 *   3. GRANTS. An active, unrevoked, in-window grant whose domain, kind, scope, per-action cap, total cap
 *      and use count all fit approves the action in the owner's place. A money grant must carry a
 *      step-up timestamp (decision R1: "yes, with step-up").
 *   4. Otherwise: needs the owner. **Missing policy permits nothing.**
 *   An ALLOW rule never approves anything. It only permits Aria to PREPARE (draft, never send) that
 *   kind of work unasked — `mayPrepare()`. Approval authority comes only from a grant, which the owner
 *   creates with a step-up for money.
 *
 * A rule is ACTIVE only when the owner confirmed it (`confirmed_by` set) — Aria may PROPOSE a rule, never
 * activate one. The database CHECK `aria_standing_rules_active_needs_owner` enforces the same thing.
 *
 * AMOUNT THRESHOLDS: for deny / require_approval, `max_amount_cents` means "applies to amounts OVER this"
 * (null = any amount). An action whose amount is UNKNOWN still matches a thresholded deny/hold rule —
 * the conservative reading; an unknown $ cannot prove it is under the line. For a grant, the amount
 * must be KNOWN and at or under the per-action cap — a grant never approves an unpriced action.
 */

export const DOMAINS = ['money', 'people', 'growth', 'supply', 'compliance'] as const
export type Domain = (typeof DOMAINS)[number]
export type RuleEffect = 'deny' | 'require_approval' | 'allow'
export type RuleStatus = 'proposed' | 'active' | 'paused' | 'retired'

export interface RuleScope {
  outlet_id?: string
  supplier_name?: string
  /** 0 = Sunday … 6 = Saturday, in the VENUE's timezone. */
  weekdays?: number[]
  staff_member_id?: string
}

export interface StandingRule {
  id: string
  effect: RuleEffect
  domains: string[]
  action_kinds: string[]
  max_amount_cents: number | null
  scope: RuleScope
  status: RuleStatus | string
  confirmed_by: string | null
  valid_from: string
  expires_at: string | null
}

export interface ApprovalGrant {
  id: string
  label: string
  domain: string
  action_kinds: string[]
  scope: RuleScope
  per_action_cap_cents: number
  total_cap_cents: number | null
  max_uses: number | null
  granted_by: string
  stepup_verified_at: string | null
  valid_from: string
  expires_at: string
  revoked_at: string | null
}

/** What the gate needs to know about one proposed action (an aria_autopilot_actions row or an Ask action). */
export interface GateAction {
  domain: string | null
  /** kind ?? action_type ?? agent_type — the rows in production carry the kind in any of the three. */
  kinds: string[]
  amount_cents: number | null
  outlet_id?: string | null
  supplier_name?: string | null
  staff_member_id?: string | null
}

export interface GateContext {
  now: Date
  /** Day of week (0 Sun … 6 Sat) in the venue's timezone — weekday-scoped rules use it. */
  venueWeekday: number
  /** Cents already consumed per grant id, and uses per grant id (from aria_approval_grant_uses). */
  usedCents: Record<string, number>
  usedCount: Record<string, number>
}

export type GateDecision =
  | { decision: 'blocked'; rule_id: string; reason: string }
  | { decision: 'held_for_approval'; rule_id: string; reason: string }
  | { decision: 'approve_by_grant'; grant_id: string; reason: string }
  | { decision: 'needs_approval'; reason: string }

const lc = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

export function isRuleActive(r: StandingRule, now: Date): boolean {
  if (r.status !== 'active' || !r.confirmed_by) return false
  if (new Date(r.valid_from).getTime() > now.getTime()) return false
  if (r.expires_at && new Date(r.expires_at).getTime() <= now.getTime()) return false
  return true
}

export function isGrantLive(g: ApprovalGrant, now: Date): boolean {
  if (g.revoked_at) return false
  const t = now.getTime()
  if (new Date(g.valid_from).getTime() > t) return false
  if (new Date(g.expires_at).getTime() <= t) return false
  // R1 — a money grant without a step-up is not authority, whatever the row says.
  if (g.domain === 'money' && !g.stepup_verified_at) return false
  return true
}

function scopeFits(scope: RuleScope | null | undefined, a: GateAction, ctx: GateContext): boolean {
  const s = scope ?? {}
  if (s.outlet_id && s.outlet_id !== (a.outlet_id ?? null)) return false
  if (s.supplier_name && lc(s.supplier_name) !== lc(a.supplier_name)) return false
  if (s.staff_member_id && s.staff_member_id !== (a.staff_member_id ?? null)) return false
  if (Array.isArray(s.weekdays) && s.weekdays.length > 0 && !s.weekdays.includes(ctx.venueWeekday)) return false
  return true
}

function kindsMatch(ruleKinds: string[], actionKinds: string[]): boolean {
  if (ruleKinds.length === 0) return true
  const set = new Set(actionKinds.map(lc))
  return ruleKinds.some(k => set.has(lc(k)))
}

/** Does this rule's TARGET (domain, kind, scope) cover the action? Amount is checked separately. */
export function ruleTargets(r: StandingRule, a: GateAction, ctx: GateContext): boolean {
  const domainOk = r.domains.length === 0 || (a.domain !== null && r.domains.includes(a.domain))
  if (!domainOk) return false
  if (!kindsMatch(r.action_kinds, a.kinds)) return false
  return scopeFits(r.scope, a, ctx)
}

function overThreshold(r: StandingRule, a: GateAction): boolean {
  if (r.max_amount_cents === null || r.max_amount_cents === undefined) return true
  if (a.amount_cents === null || a.amount_cents === undefined) return true // unknown → conservative
  return a.amount_cents > r.max_amount_cents
}

export function grantFits(g: ApprovalGrant, a: GateAction, ctx: GateContext): boolean {
  if (!isGrantLive(g, ctx.now)) return false
  if (a.domain !== g.domain) return false
  if (!kindsMatch(g.action_kinds, a.kinds) || g.action_kinds.length === 0) return false
  if (!scopeFits(g.scope, a, ctx)) return false
  if (a.amount_cents === null || a.amount_cents === undefined || a.amount_cents < 0) return false
  if (a.amount_cents > g.per_action_cap_cents) return false
  const used = ctx.usedCents[g.id] ?? 0
  if (g.total_cap_cents !== null && used + a.amount_cents > g.total_cap_cents) return false
  const uses = ctx.usedCount[g.id] ?? 0
  if (g.max_uses !== null && uses + 1 > g.max_uses) return false
  return true
}

const money = (c: number | null) => (c === null ? 'any amount' : '$' + (c / 100).toFixed(2))

/** THE GATE. Deny → hold → grant → owner. Pure. */
export function evaluateGate(a: GateAction, rules: StandingRule[], grants: ApprovalGrant[], ctx: GateContext): GateDecision {
  const live = rules.filter(r => isRuleActive(r, ctx.now))
  for (const r of live) {
    if (r.effect === 'deny' && ruleTargets(r, a, ctx) && overThreshold(r, a)) {
      return { decision: 'blocked', rule_id: r.id, reason: 'Your rule blocks this' + (r.max_amount_cents !== null ? ' over ' + money(r.max_amount_cents) : '') + '.' }
    }
  }
  for (const r of live) {
    if (r.effect === 'require_approval' && ruleTargets(r, a, ctx) && overThreshold(r, a)) {
      return { decision: 'held_for_approval', rule_id: r.id, reason: 'Your rule says to ask you first' + (r.max_amount_cents !== null ? ' over ' + money(r.max_amount_cents) : '') + '.' }
    }
  }
  for (const g of grants) {
    if (grantFits(g, a, ctx)) return { decision: 'approve_by_grant', grant_id: g.id, reason: 'Approved under "' + g.label + '".' }
  }
  return { decision: 'needs_approval', reason: 'No rule or approval covers this — it waits for you.' }
}

/** An ALLOW rule lets Aria PREPARE (draft, never send) this kind of work without being asked. */
export function mayPrepare(a: GateAction, rules: StandingRule[], ctx: GateContext): StandingRule | null {
  const live = rules.filter(r => isRuleActive(r, ctx.now))
  if (live.some(r => r.effect === 'deny' && ruleTargets(r, a, ctx))) return null
  return live.find(r => r.effect === 'allow' && ruleTargets(r, a, ctx)
    && (r.max_amount_cents === null || (a.amount_cents !== null && a.amount_cents <= r.max_amount_cents))) ?? null
}

/** Normalise a raw aria_autopilot_actions row into the gate's view of it. */
export function gateActionFromRow(row: Record<string, unknown>): GateAction {
  const data = (row.action_data && typeof row.action_data === 'object' ? row.action_data : {}) as Record<string, unknown>
  const kinds = [row.kind, row.action_type, row.agent_type].filter((k): k is string => typeof k === 'string' && k.length > 0)
  const amt = row.amount_cents
  return {
    domain: typeof row.domain === 'string' ? row.domain : null,
    kinds,
    amount_cents: typeof amt === 'number' ? amt : (typeof amt === 'string' && amt !== '' && Number.isFinite(Number(amt)) ? Number(amt) : null),
    outlet_id: (row.outlet_id as string | null) ?? null,
    supplier_name: typeof data.supplier_name === 'string' ? data.supplier_name : (typeof data.supplier === 'string' ? data.supplier : null),
    staff_member_id: typeof data.staff_member_id === 'string' ? data.staff_member_id : null,
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * PLAIN ENGLISH → POLICY. Code-first, no model call ($0, RULE 11). A sentence the compiler cannot
 * read returns null and the owner is told so — never a guessed rule.
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

interface Topic { re: RegExp; domains: Domain[]; kinds: string[]; label: string }

/** Most specific first. Kinds are the ones live rows actually carry (read 21 Dec 2026). */
const TOPICS: Topic[] = [
  { re: /\b(supplier (bills?|invoices?)|pay(ing)? (the )?suppliers?)\b/i, domains: ['money'], kinds: ['supplier_bills'], label: 'supplier bills' },
  { re: /\b(pay ?runs?|payroll|wages|paying (the )?staff)\b/i, domains: ['money'], kinds: ['pay_run'], label: 'pay runs' },
  { re: /\b(chas(e|ing) invoices?|invoice chas\w*|overdue invoices?)\b/i, domains: ['money'], kinds: ['invoice_chase'], label: 'invoice chasing' },
  { re: /\b(price (changes?|rises?|increases?|drops?)|change (my |the )?prices?|prices?)\b/i, domains: ['money'], kinds: ['bulk_price_update', 'price_change'], label: 'price changes' },
  { re: /\b(re-?orders?|purchase orders?|\bpos?\b|stock orders?|supplier orders?|orders? from (my )?suppliers?|(weekly |the )?supplier order)\b/i, domains: ['supply'], kinds: [], label: 'supplier orders' },
  { re: /\b(rosters?|shifts?)\b/i, domains: ['people'], kinds: ['roster_publish', 'create_roster'], label: 'rosters' },
  { re: /\b(leave( requests?)?|time off)\b/i, domains: ['people'], kinds: ['leave_request'], label: 'leave requests' },
  { re: /\b(win-?back|campaigns?|promos?|promotions?|texts? to customers|sms to customers|emails? to customers)\b/i, domains: ['growth'], kinds: ['winback_campaign', 'campaign'], label: 'customer campaigns' },
  { re: /\b(reels?|social (posts?|media)|instagram|tiktok|facebook posts?)\b/i, domains: ['growth'], kinds: ['reel_schedule'], label: 'social posts' },
  { re: /\b(review (replies|requests?)|reply(ing)? to reviews?)\b/i, domains: ['growth'], kinds: ['review_request', 'review_reply'], label: 'review replies' },
]

const SUPPLIER_RE = /\b(?:from|with|to)\s+([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*)?)\b/
const NAMED_SUPPLIER_RE = /\b(?:approve|for)\s+([A-Z][\w&'.-]+)\s+(?:pos?|purchase orders?|orders?|re-?orders?|bills?)\b/i

/** "$300", "300 dollars", "$1.2k", "$1,500" → cents. */
export function parseMoneyCents(s: string): number | null {
  const m = s.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(k)?\b|\b([\d,]+(?:\.\d+)?)\s*(k)?\s*(?:dollars|bucks)\b/i)
  if (!m) return null
  const raw = (m[1] ?? m[3] ?? '').replace(/,/g, '')
  const n = Number(raw) * ((m[2] ?? m[4]) ? 1000 : 1)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null
}

export interface CompiledRule {
  effect: RuleEffect
  domains: Domain[]
  action_kinds: string[]
  max_amount_cents: number | null
  scope: RuleScope
  /** How Aria reads it back to the owner, in plain words. */
  summary: string
}

export function compileRule(sentence: string): CompiledRule | null {
  const s = sentence.trim()
  if (s.length < 6 || s.length > 300) return null
  // "Ask first" wins; then "prepare/draft" (its "(never send)" is the point of an allow, not a deny); then
  // a plain negation is a deny.
  let effect: RuleEffect | null = null
  if (/\b(always ask|ask (me )?(first|before)|check with me|get my (ok|okay|approval|sign[- ]?off)|needs? my (ok|approval)|run it by me)\b/i.test(s)) effect = 'require_approval'
  else if (/\b(auto[- ]?prepare|prepare|draft|have .* ready|get .* ready|line up)\b/i.test(s)) effect = 'allow'
  else if (/\b(never|don'?t|do not|no)\b/i.test(s)) effect = 'deny'
  if (!effect) return null
  const topic = TOPICS.find(t => t.re.test(s))
  if (!topic) return null

  const over = s.match(/\b(?:over|above|more than|greater than|exceeding|>)\s*(\$?\s*[\d,]+(?:\.\d+)?\s*k?(?:\s*dollars)?)/i)
  const under = s.match(/\b(?:under|below|less than|up to|<)\s*(\$?\s*[\d,]+(?:\.\d+)?\s*k?(?:\s*dollars)?)/i)
  const toCents = (x: string) => parseMoneyCents(/\$/.test(x) ? x : '$' + x)
  let max: number | null = null
  if (effect !== 'allow' && over) max = toCents(over[1])
  if (effect === 'allow' && under) max = toCents(under[1])

  const scope: RuleScope = {}
  const sup = s.match(NAMED_SUPPLIER_RE) ?? (topic.domains.includes('supply') ? s.match(SUPPLIER_RE) : null)
  if (sup && !/^(the|my|our|any|all|me|you|aria)$/i.test(sup[1])) scope.supplier_name = sup[1]
  const days = weekdaysIn(s)
  if (days.length) scope.weekdays = days

  const amountWords = max === null ? '' : (effect === 'allow' ? ' up to ' : ' over ') + money(max)
  const who = scope.supplier_name ? ' from ' + scope.supplier_name : ''
  const when = days.length ? ' on ' + days.map(d => DAY_NAMES[d]).join(', ') : ''
  const summary = effect === 'deny' ? 'Never do ' + topic.label + who + amountWords + when + '.'
    : effect === 'require_approval' ? 'Always ask you before ' + topic.label + who + amountWords + when + '.'
    : 'Aria may prepare ' + topic.label + who + amountWords + when + ' for you to approve — it never sends them.'
  return { effect, domains: topic.domains, action_kinds: topic.kinds, max_amount_cents: max, scope, summary }
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
function weekdaysIn(s: string): number[] {
  const out: number[] = []
  DAY_NAMES.forEach((d, i) => { if (new RegExp('\\b' + d + 's?\\b', 'i').test(s)) out.push(i) })
  if (/\bweekends?\b/i.test(s)) out.push(0, 6)
  return [...new Set(out)].sort()
}

export interface CompiledGrant {
  label: string
  domain: Domain
  action_kinds: string[]
  per_action_cap_cents: number
  total_cap_cents: number | null
  scope: RuleScope
  days: number
}

/** "Approve Bidfood POs under $200, this week only" → a grant draft. Null if no cap or kind is readable. */
export function compileGrant(sentence: string): CompiledGrant | null {
  const s = sentence.trim()
  if (s.length < 6 || s.length > 300) return null
  const topic = TOPICS.find(t => t.re.test(s))
  if (!topic) return null
  const under = s.match(/\b(?:under|below|less than|up to|<)\s*(\$?\s*[\d,]+(?:\.\d+)?\s*k?)/i)
  const cap = under ? parseMoneyCents(/\$/.test(under[1]) ? under[1] : '$' + under[1]) : null
  if (!cap || cap <= 0) return null
  const totalM = s.match(/\b(?:total|in all|altogether)\s*(?:of\s*)?(\$\s*[\d,]+(?:\.\d+)?\s*k?)/i)
  const total = totalM ? parseMoneyCents(totalM[1]) : null
  let days = 7
  const forDays = s.match(/\bfor\s+(\d{1,2})\s+days?\b/i)
  if (forDays) days = Number(forDays[1])
  else if (/\btoday( only)?\b/i.test(s)) days = 1
  else if (/\bthis month\b|\bfor a month\b/i.test(s)) days = 30
  else if (/\bthis week\b|\bfor a week\b/i.test(s)) days = 7
  days = Math.max(1, Math.min(90, days))
  const scope: RuleScope = {}
  const sup = s.match(NAMED_SUPPLIER_RE) ?? s.match(SUPPLIER_RE)
  if (sup && !/^(the|my|our|any|all|me|you|aria|approve)$/i.test(sup[1])) scope.supplier_name = sup[1]
  // A grant must name ≥1 kind (CHECK). A supply topic carries none in data, so name the PO kind.
  const kinds = topic.kinds.length ? topic.kinds : (topic.domains[0] === 'supply' ? ['purchase_order'] : [])
  if (kinds.length === 0) return null
  const label = 'Approve ' + (scope.supplier_name ? scope.supplier_name + ' ' : '') + topic.label + ' up to ' + money(cap)
    + (total !== null ? ' (' + money(total) + ' total)' : '') + ', ' + (days === 1 ? 'today only' : 'for ' + days + ' days')
  return { label: label.slice(0, 200), domain: topic.domains[0], action_kinds: kinds, per_action_cap_cents: cap, total_cap_cents: total !== null && total >= cap ? total : null, scope, days }
}

/** Ask Aria's own action types → the policy domain they belong to (for the executor chokepoint). */
// Only types whose meaning IS the rule topic are mapped: a stock count correction (adjust_stock) is not a
// "supplier order", and marking a product inactive is not a "campaign" — an unmapped type has domain null,
// so only a rule that names its exact kind can reach it.
export const ASK_ACTION_DOMAIN: Record<string, Domain> = {
  bulk_price_update: 'money', create_roster: 'people', create_purchase_order: 'supply',
  create_promotion: 'growth', send_campaign: 'growth',
}
