import { supabaseAdmin } from '@/lib/supabase-admin'
import { memoryWriteGate, classifySensitivity } from '@/lib/aria/memory/write-gate'
import { HOUSE_RULE_KIND } from '@/lib/aria/house-rules'
import { loadDownvotes, type Downvote } from './downvotes'
import type { FeedbackReasonCode } from '@/lib/aria/ask/feedback'
import { answeredByOwner, IN_A_ROW, LOOSENS, loosens, oppositeTopic, patterns, SETTLED_PREFIX, type Settled } from './settled-rules'

/** MS-NOTICE (M87) — both kinds of suggestion: from thumbs-down, and from how the owner answers. */
const OPEN_TOPICS = `topic.like.feedback:%,topic.like.${SETTLED_PREFIX}%`

/**
 * FEEDBACK-LEARN-1 P2 — ACROSS CHATS: repeated 👎s about one topic become a PROPOSED house rule.
 *
 * "You've marked 3 answers about takings wrong — always say whether takings include GST?"
 *
 * CODE-FIRST, NO MODEL CALL. A 👎 already carries a reason code and the owner's note, and the
 * question says what it was about; keyword topics + the dominant reason + a few phrases in the notes
 * (GST, gross/net, which dates) give a rule worded from a fixed set. A Haiku summary was considered
 * and not needed (RULE 11: $0) — and a fixed wording is one the owner can trust to mean the same
 * thing tomorrow.
 *
 * WHERE IT LIVES — no DDL. `aria_standing_rules` is the ACTION-GATING table (deny / require approval /
 * allow an action kind or domain); an answer preference has no action kind, so it does not fit its
 * CHECKs. An answer preference is a HOUSE RULE: `aria_business_memory kind='house_rule'` (house-rules.ts),
 * which every lane's house-rules block reads — but only ACTIVE rows (`is_active = true`).
 *
 *   PROPOSED  = kind 'house_rule', source_type 'signal', is_active FALSE, deleted_at null,
 *               topic 'feedback:<topic>'. Every memory reader filters is_active = true (swept: 15
 *               files), so a proposal never reaches a prompt.
 *   CONFIRMED = the owner taps "Make it a rule" → is_active true, source_type 'owner_stated',
 *               owner_edited_at stamped, confidence 1, importance 9 (exactly createHouseRule's values).
 *   DISMISSED = "Not now" → deleted_at + deleted_reason 'owner_dismissed_proposal'. Soft; the row stays.
 *
 * NEVER AUTO-ACTIVATES. Nothing in this file writes is_active = true; only the owner's confirm does
 * (`confirmProposal`).
 *
 * PRIVACY. Private chats are excluded at the read (downvotes.ts). Memory paused (or settings
 * unreadable) → nothing proposed (memoryWriteGate, fail closed). A cluster whose questions or notes are
 * sensitive (health, family, money trouble, staff discipline) is proposed only if the owner opted in,
 * and then marked sensitive.
 */

export const MIN_CLUSTER = 3
export const LOOKBACK_DAYS = 90
export const DISMISSED_REASON = 'owner_dismissed_proposal'
export const PROPOSAL_TOPIC_PREFIX = 'feedback:'

export type FeedbackTopic = 'takings' | 'gst_bas' | 'staff' | 'stock' | 'customers' | 'margins' | 'products' | 'dates'

export const TOPIC_LABEL: Record<FeedbackTopic, string> = {
  takings: 'takings', gst_bas: 'GST and BAS', staff: 'staff and wages', stock: 'stock',
  customers: 'customers and loyalty', margins: 'costs and margins', products: 'products and prices', dates: 'dates and opening hours',
}

/** Most specific first: "GST on my takings" is about GST before it is about takings. */
const TOPIC_PATTERNS: Array<[FeedbackTopic, RegExp]> = [
  ['gst_bas', /\b(gst|bas|tax|ato)\b/i],
  ['staff', /\b(staff|wages?|roster\w*|shifts?|award|payroll|super(annuation)?|employees?|timesheets?)\b/i],
  ['margins', /\b(margins?|gp|gross profit|profit|cogs|cost of goods|food cost|costs?)\b/i],
  ['stock', /\b(stock|inventory|reorder\w*|par levels?|suppliers?|deliver(y|ies)|waste|wastage)\b/i],
  ['customers', /\b(customers?|loyalty|members?|points|regulars?)\b/i],
  ['takings', /\b(takings?|take|took|sales|sold|revenue|turnover|made|earn\w*|income)\b/i],
  ['products', /\b(products?|items?|menu|prices?|best[- ]sell\w*|top[- ]sell\w*|sku)\b/i],
  ['dates', /\b(today|yesterday|this week|last week|month|date|holiday|open(ing)?|clos(e|ed|ing)|trading hours)\b/i],
]

/** The topic of one 👎: from the question first, then the owner's note. null = no topic (not clustered). */
export function topicOf(question: string | null | undefined, note?: string | null): FeedbackTopic | null {
  for (const text of [question ?? '', note ?? '']) {
    for (const [t, re] of TOPIC_PATTERNS) if (re.test(text)) return t
  }
  return null
}

export interface Cluster {
  topic: FeedbackTopic
  /** Distinct answers marked 👎 about this topic. */
  count: number
  ids: string[]
  dominantReason: FeedbackReasonCode | null
  rule: string
  latestAt: string
  sensitive: boolean
  /** S1-2 — the chat of the newest 👎 in it. */
  conversationId?: string | null
}

/** The rule wording for a cluster. Pure, from a fixed set — never free text, never a figure. */
export function ruleFor(topic: FeedbackTopic, reason: FeedbackReasonCode | null, notes: string[]): string {
  const all = notes.join(' \n ')
  const label = TOPIC_LABEL[topic]
  if (/\bgst\b/i.test(all) && (topic === 'takings' || topic === 'gst_bas' || topic === 'products' || topic === 'margins')) {
    return 'When you give ' + (topic === 'gst_bas' ? 'takings, sales or GST' : label) + ' figures, always say whether they include GST.'
  }
  if (/\b(gross|net)\b/i.test(all) && (topic === 'takings' || topic === 'margins')) {
    return 'When you give ' + label + ' figures, always say whether they are gross or net of refunds and discounts.'
  }
  if (/\b(wrong (day|week|month|period|dates?)|last week|this week|yesterday|which (day|week|dates?)|period)\b/i.test(all)) {
    return 'Always say exactly which dates a ' + label + ' figure covers.'
  }
  switch (reason) {
    case 'wrong_number': return 'Answers about ' + label + ': say which dates and which records each figure comes from, and check it against the records before stating it.'
    case 'wrong_advice': return 'Advice about ' + label + ': say what it is based on, and check it fits how this business runs before recommending it.'
    case 'not_what_i_asked': return 'Questions about ' + label + ': answer exactly what was asked first, in a line or two, before anything else.'
    default: return 'Answers about ' + label + ': show where each figure comes from, and ask a short question when it is not clear what is being asked.'
  }
}

/** Group 👎s by topic; a cluster needs MIN_CLUSTER distinct answers. Pure. Largest first. */
export function clusterDownvotes(rows: Downvote[]): Cluster[] {
  const by = new Map<FeedbackTopic, Downvote[]>()
  for (const r of rows) {
    const t = topicOf(r.question, r.reason)
    if (!t) continue
    const k = r.conversationId + '|' + Date.parse(r.messageTs)
    const list = by.get(t) ?? []
    if (list.some(x => x.conversationId + '|' + Date.parse(x.messageTs) === k)) continue
    list.push(r)
    by.set(t, list)
  }
  const out: Cluster[] = []
  for (const [topic, list] of by) {
    if (list.length < MIN_CLUSTER) continue
    const tally = new Map<string, number>()
    for (const r of list) if (r.reasonCode) tally.set(r.reasonCode, (tally.get(r.reasonCode) ?? 0) + 1)
    const dominant = ([...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null) as FeedbackReasonCode | null
    const notes = list.map(r => r.reason ?? '').filter(Boolean)
    out.push({
      topic,
      count: list.length,
      ids: list.map(r => r.id),
      dominantReason: dominant,
      rule: ruleFor(topic, dominant, notes),
      latestAt: list.map(r => r.ratedAt).sort().at(-1)!,
      conversationId: [...list].sort((a, b) => a.ratedAt.localeCompare(b.ratedAt)).at(-1)!.conversationId ?? null,
      sensitive: list.some(r => classifySensitivity((r.question ?? '') + ' ' + (r.reason ?? '')) === 'sensitive'),
    })
  }
  return out.sort((a, b) => b.count - a.count)
}

export interface ExistingProposalRow { topic: string | null; is_active: boolean; deleted_at: string | null }

/**
 * Should this cluster be proposed, given the rows already written for its topic? Pure.
 *   a live proposal or an active rule for the topic → no (never a duplicate);
 *   dismissed/retired → only when MIN_CLUSTER NEW 👎s arrived after it was put away.
 */
export function shouldPropose(c: Cluster, rowsForTopic: ExistingProposalRow[], downvotesForTopic: Array<{ ratedAt: string }>): boolean {
  if (rowsForTopic.some(r => !r.deleted_at)) return false
  const lastPutAway = rowsForTopic.map(r => r.deleted_at!).sort().at(-1)
  if (!lastPutAway) return true
  const since = Date.parse(lastPutAway)
  return downvotesForTopic.filter(d => Date.parse(d.ratedAt) > since).length >= MIN_CLUSTER
}

/** The card's question. Pure. The count is what was measured; the rule is the proposal's own text. */
export function proposalQuestion(count: number | null, topicLabel: string, rule: string): string {
  const lead = count != null
    ? 'You’ve marked ' + count + ' answers about ' + topicLabel + ' wrong.'
    : 'You’ve marked several answers about ' + topicLabel + ' wrong.'
  return lead + ' Make this a house rule? “' + rule + '”'
}

export type ProposeResult = { proposed: number; skipped?: string; error?: string }

/**
 * Write PROPOSED house rules for this business's repeated 👎s. Never activates anything. Never throws.
 */
export async function proposeRulesFromFeedback(businessId: string, now: Date = new Date()): Promise<ProposeResult> {
  try {
    const gate = await memoryWriteGate(businessId)
    if (!gate.allowed) return { proposed: 0, skipped: gate.reason }
    const since = new Date(now.getTime() - LOOKBACK_DAYS * 86400000).toISOString()
    const dv = await loadDownvotes(businessId, { sinceIso: since, limit: 300 })
    if (!dv.ok) { console.error('[feedback/proposals] downvotes read failed:', dv.error); return { proposed: 0, error: dv.error } }
    const clusters = clusterDownvotes(dv.rows)
    if (clusters.length === 0) return { proposed: 0 }

    const { data: existing, error } = await supabaseAdmin
      .from('aria_business_memory')
      .select('topic, is_active, deleted_at')
      .eq('business_id', businessId)
      .eq('kind', HOUSE_RULE_KIND)
      .like('topic', PROPOSAL_TOPIC_PREFIX + '%')
    if (error) { console.error('[feedback/proposals] existing read failed:', error.message); return { proposed: 0, error: error.message } }

    const inserts: Record<string, unknown>[] = []
    for (const c of clusters) {
      const topic = PROPOSAL_TOPIC_PREFIX + c.topic
      const rows = ((existing ?? []) as ExistingProposalRow[]).filter(r => r.topic === topic)
      const dvs = dv.rows.filter(r => topicOf(r.question, r.reason) === c.topic)
      if (!shouldPropose(c, rows, dvs)) continue
      if (c.sensitive && !gate.settings?.sensitiveOptIn) continue
      inserts.push({
        business_id: businessId,
        kind: HOUSE_RULE_KIND,
        content: c.rule,
        topic,
        source_type: 'signal',
        source_conversation_id: c.conversationId ?? null,
        confidence: 0.5,
        importance: 7,
        is_active: false,             // PROPOSED — only the owner's confirm makes it a rule
        sensitivity: c.sensitive ? 'sensitive' : 'normal',
      })
    }
    if (inserts.length === 0) return { proposed: 0 }
    const { error: insErr } = await supabaseAdmin.from('aria_business_memory').insert(inserts)
    if (insErr) { console.error('[feedback/proposals] insert failed:', insErr.message); return { proposed: 0, error: insErr.message } }
    return { proposed: inserts.length }
  } catch (e) {
    console.error('[feedback/proposals] threw:', (e as Error).message)
    return { proposed: 0, error: (e as Error).message }
  }
}

export interface ProposalView {
  id: string
  topic: FeedbackTopic | null
  topic_label: string
  rule: string
  /** Distinct 👎 answers about this topic in the lookback; null = could not be counted (never 0). */
  evidence_count: number | null
  question: string
  created_at: string
  /** M87 — from three answers: what they were. Empty when they are too old to read back. */
  cases?: Array<{ title: string; yes: boolean; at: string }>
}

/** The open proposals for the card, newest first. */
export async function listProposals(businessId: string): Promise<{ ok: true; proposals: ProposalView[] } | { ok: false; error: string }> {
  const { data, error } = await supabaseAdmin
    .from('aria_business_memory')
    .select('id, content, topic, created_at')
    .eq('business_id', businessId)
    .eq('kind', HOUSE_RULE_KIND)
    .eq('source_type', 'signal')
    .eq('is_active', false)
    .is('deleted_at', null)
    .is('superseded_by', null)
    .or(OPEN_TOPICS)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) return { ok: false, error: error.message }
  if (!data || data.length === 0) return { ok: true, proposals: [] }
  const dv = await loadDownvotes(businessId, { sinceIso: new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString(), limit: 300 })
  const counts = new Map<string, number>()
  if (dv.ok) for (const r of dv.rows) { const t = topicOf(r.question, r.reason); if (t) counts.set(t, (counts.get(t) ?? 0) + 1) }
  const settled = data.some(r => String(r.topic).startsWith(SETTLED_PREFIX)) ? await answeredByOwner(businessId) : null
  const found: Settled[] = settled?.ok ? patterns(settled.rows) : []
  return {
    ok: true,
    proposals: data.map(r => {
      if (String(r.topic).startsWith(SETTLED_PREFIX)) {
        const p = found.find(f => f.topic === r.topic), yes = String(r.topic).endsWith(':yes'), about = p?.label ?? 'one kind of suggestion'
        return { id: String(r.id), topic: null, topic_label: about, rule: String(r.content), evidence_count: null, question: `You said ${yes ? 'yes' : 'no'} ${IN_A_ROW} times in a row to ${about}. Make this a house rule?`, created_at: String(r.created_at), cases: (p?.cases ?? []).map(c => ({ title: c.title, yes: c.yes, at: c.at })) }
      }
      const key = String(r.topic ?? '').slice(PROPOSAL_TOPIC_PREFIX.length) as FeedbackTopic
      const label = TOPIC_LABEL[key] ?? 'one topic'
      const n = dv.ok ? (counts.get(key) ?? null) : null
      return { id: String(r.id), topic: TOPIC_LABEL[key] ? key : null, topic_label: label, rule: String(r.content), evidence_count: n, question: proposalQuestion(n, label, String(r.content)), created_at: String(r.created_at) }
    }),
  }
}

/** The guard every proposal update carries: this business, a still-open feedback proposal. */
function openProposal(businessId: string, id: string) {
  return supabaseAdmin
    .from('aria_business_memory')
    .select('id, topic')
    .eq('id', id)
    .eq('business_id', businessId)
    .eq('kind', HOUSE_RULE_KIND)
    .eq('source_type', 'signal')
    .eq('is_active', false)
    .is('deleted_at', null)
    .or(OPEN_TOPICS)
}

/**
 * THE OWNER CONFIRMS. Only path that activates a proposal. The owner may reword it (≥ 5, ≤ 500 chars);
 * the stored rule is then theirs: source_type 'owner_stated', owner_edited_at stamped.
 */
export async function confirmProposal(businessId: string, id: string, content?: string | null): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const words = typeof content === 'string' ? content.trim() : null
  if (words != null && words.length < 5) return { ok: false, status: 422, error: 'A house rule needs a few words.' }
  if (words != null && words.length > 500) return { ok: false, status: 422, error: 'Keep a house rule under 500 characters.' }
  if (words != null && loosens(words)) return { ok: false, status: 422, error: LOOSENS }
  const { data: row, error: rErr } = await openProposal(businessId, id).maybeSingle()
  if (rErr) return { ok: false, status: 500, error: 'That suggestion could not be read, so nothing changed.' }
  if (!row) return { ok: false, status: 404, error: 'That suggestion is no longer open.' }
  const now = new Date().toISOString()
  const { data, error } = await supabaseAdmin
    .from('aria_business_memory')
    .update({ is_active: true, source_type: 'owner_stated', owner_edited_at: now, confidence: 1, importance: 9, ...(words ? { content: words, sensitivity: classifySensitivity(words) } : {}) })
    .eq('id', id).eq('business_id', businessId).eq('kind', HOUSE_RULE_KIND).eq('source_type', 'signal').eq('is_active', false).is('deleted_at', null)
    .select('id')
    .maybeSingle()
  if (error) return { ok: false, status: 500, error: 'The rule was not saved. Try again.' }
  if (!data) return { ok: false, status: 409, error: 'That suggestion changed while you were looking at it.' }
  const other = oppositeTopic(String((row as { topic?: string | null }).topic ?? ''))
  if (other) {
    const { error: oErr } = await supabaseAdmin.from('aria_business_memory').update({ is_active: false, deleted_at: now, deleted_reason: 'superseded', superseded_by: id }).eq('business_id', businessId).eq('kind', HOUSE_RULE_KIND).eq('topic', other).eq('is_active', true).is('deleted_at', null)
    if (oErr) console.error('[feedback/proposals] the older, opposite rule was not put away:', oErr.message)
  }
  return { ok: true }
}

/** THE OWNER SAYS "NOT NOW". Soft: the row stays, marked dismissed; the topic is re-proposed only after new 👎s. */
export async function dismissProposal(businessId: string, id: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data, error } = await supabaseAdmin
    .from('aria_business_memory')
    .update({ deleted_at: new Date().toISOString(), deleted_reason: DISMISSED_REASON })
    .eq('id', id).eq('business_id', businessId).eq('kind', HOUSE_RULE_KIND).eq('source_type', 'signal').eq('is_active', false).is('deleted_at', null)
    .or(OPEN_TOPICS)
    .select('id')
    .maybeSingle()
  if (error) return { ok: false, status: 500, error: 'That was not saved. Try again.' }
  if (!data) return { ok: false, status: 404, error: 'That suggestion is no longer open.' }
  return { ok: true }
}
