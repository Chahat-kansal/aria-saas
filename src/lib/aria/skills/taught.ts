/**
 * PARITY-10 P2 — TEACH ARIA A JOB.
 *
 * The owner does a job once in chat ("/order", "drop the milk to 6 crates", "add 2 boxes of cups"), then
 * says "save this as a skill". The user turns of that chat become the skill's STEPS, in plain words, and the
 * skill gets a slash of its own (`/monday-order`). The owner edits the steps in plain words on the Skills
 * sheet; running the slash replays them.
 *
 * STORAGE — no DDL. An `aria_skills` row (kind 'skill', built_in false) as every custom skill already is:
 *   system_prompt_addition = the steps rendered as instructions (what the main lane is told)
 *   data_scope.taught      = { slash, steps[], base, source_conversation_id } (the editable spec)
 *   allowed_tools          = [] (read-only default; writes stay proposals, P4)
 * `data_scope` was added by ARIA-AGENTS-1a as "scoping hints"; a taught skill's spec is the scope of the job.
 * A taught row is NEVER part of the always-on persona block in main.ts — it runs only when its slash is used.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { JOB_SKILLS, findJobSkill } from './registry'
import { SKILL_SLASH_RE, TEACH_RE } from './invoke'

export { TEACH_RE }

export interface TaughtSpec {
  name: string
  slash: string
  steps: string[]
  base: string | null
}

export interface TaughtScope {
  taught: { slash: string; steps: string[]; base: string | null; source_conversation_id: string | null }
}

const ACK_RE = /^\s*(yes|yep|yeah|ok(ay)?|sure|thanks?( you)?|cheers|great|perfect|confirm|go ahead|do it|no|nope)[.!\s]*$/i
const NAME_RE = /\b(?:called|named)\s+["“']?([\w][\w &'’-]{1,40}?)["”']?\s*[.!?]?\s*$/i

export function slugify(name: string): string {
  return name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') || 'my-job'
}

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * Pure: the spec from the chat's user turns. Superseded turns, acknowledgements and the teach command
 * itself are dropped; a job slash becomes the skill's BASE (its runner runs first) and a step that says so.
 */
export function composeTaughtSkill(message: string, history: ReadonlyArray<{ role: string; content: string; superseded_at?: string | null }>): TaughtSpec | null {
  const steps: string[] = []
  let base: string | null = null
  for (const m of history) {
    if (m.role !== 'user' || m.superseded_at) continue
    const text = String(m.content ?? '').replace(/\s+/g, ' ').trim()
    if (!text || ACK_RE.test(text) || TEACH_RE.test(text)) continue
    const slash = text.match(SKILL_SLASH_RE)?.[1]?.toLowerCase() ?? null
    const job = findJobSkill(slash)
    if (job) {
      base ??= job.id
      const rest = text.replace(SKILL_SLASH_RE, '').trim()
      steps.push(`Run ${job.name} (/${job.slash})${rest ? ' — ' + rest : ''}`)
      continue
    }
    if (!steps.includes(text)) steps.push(text.slice(0, 300))
  }
  if (steps.length === 0) return null
  const named = message.match(NAME_RE)?.[1]?.trim()
  const name = (named || (base ? 'My ' + (findJobSkill(base)!.name.charAt(0).toLowerCase() + findJobSkill(base)!.name.slice(1)) : titleCase(steps[0].split(/\s+/).slice(0, 4).join(' ')))).slice(0, 60)
  let slash = slugify(name)
  if (findJobSkill(slash) || JOB_SKILLS.some(j => j.id === slash)) slash = (slash + '-mine').slice(0, 30)
  return { name, slash, steps: steps.slice(0, 12), base }
}

/** What the main lane is told when the owner runs the skill. */
export function taughtInstructions(spec: { name: string; slash: string; steps: readonly string[] }): string {
  return (`This is the owner's own job "${spec.name}" (/${spec.slash}), taught by showing it once. Do it the way they did, step by step:\n`
    + spec.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')
    + '\nUse this business\'s real data for every figure. Anything that would send, spend, or change stock, prices or the roster is a proposal for the owner to approve — never done.').slice(0, 1000)
}

/** Read the chat's turns, tenant-filtered. A missing conversation is an empty history, said by the caller. */
export async function readConversationTurns(businessId: string, conversationId: string): Promise<Array<{ role: string; content: string; superseded_at?: string | null }>> {
  const { data, error } = await supabaseAdmin.from('aria_conversations')
    .select('messages').eq('id', conversationId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('conversation read failed: ' + error.message)
  const msgs = (data as { messages?: unknown } | null)?.messages
  return Array.isArray(msgs) ? (msgs as Array<{ role: string; content: string; superseded_at?: string | null }>) : []
}

export interface TaughtRow { id: string; name: string; enabled: boolean | null; system_prompt_addition: string; data_scope: TaughtScope | null }

export function isTaughtRow(r: { data_scope?: unknown }): r is { data_scope: TaughtScope } {
  const t = (r.data_scope as TaughtScope | null)?.taught
  return !!t && typeof t.slash === 'string' && Array.isArray(t.steps)
}

/** The owner's taught skill for this slash (enabled ones only). */
export async function findTaughtSkill(businessId: string, slash: string): Promise<TaughtRow | null> {
  const { data, error } = await supabaseAdmin.from('aria_skills')
    .select('id, name, enabled, system_prompt_addition, data_scope')
    .eq('business_id', businessId).eq('built_in', false).eq('kind', 'skill').limit(50)
  if (error) throw new Error('aria_skills read failed: ' + error.message)
  return ((data ?? []) as TaughtRow[]).find(r => r.enabled !== false && isTaughtRow(r) && r.data_scope!.taught.slash === slash) ?? null
}

export const CUSTOM_SKILL_CAP = 20

/** Save a taught skill. Slash made unique per business; the 20-custom-skill cap the skills route enforces. */
export async function saveTaughtSkill(businessId: string, spec: TaughtSpec, conversationId: string | null): Promise<{ ok: true; id: string; slash: string } | { ok: false; reason: string }> {
  const { data: existing, error } = await supabaseAdmin.from('aria_skills')
    .select('id, data_scope').eq('business_id', businessId).eq('built_in', false).limit(100)
  if (error) throw new Error('aria_skills read failed: ' + error.message)
  const rows = (existing ?? []) as Array<{ id: string; data_scope: unknown }>
  if (rows.length >= CUSTOM_SKILL_CAP) return { ok: false, reason: `You have ${CUSTOM_SKILL_CAP} custom skills already — delete one on the Skills sheet first.` }
  const taken = new Set(rows.filter(isTaughtRow).map(r => (r.data_scope as TaughtScope).taught.slash))
  let slash = spec.slash
  for (let n = 2; taken.has(slash); n++) slash = (spec.slash.slice(0, 27) + '-' + n)
  const scope: TaughtScope = { taught: { slash, steps: spec.steps, base: spec.base, source_conversation_id: conversationId } }
  const { data, error: insErr } = await supabaseAdmin.from('aria_skills').insert({
    business_id: businessId,
    name: spec.name.slice(0, 80),
    icon: '🧩',
    description: ('Taught by you · /' + slash + ' · ' + spec.steps.length + ' step' + (spec.steps.length === 1 ? '' : 's')).slice(0, 200),
    system_prompt_addition: taughtInstructions({ ...spec, slash }),
    built_in: false,
    enabled: true,
    kind: 'skill',
    allowed_tools: [],
    data_scope: scope,
  }).select('id').single()
  if (insErr || !data) throw new Error('aria_skills insert failed: ' + (insErr?.message ?? 'no row'))
  return { ok: true, id: String((data as { id: string }).id), slash }
}

/** Edit a taught skill's steps (plain words, one per line) — the spec and the instructions move together. */
export function editTaughtScope(scope: TaughtScope, name: string, steps: readonly string[]): { data_scope: TaughtScope; system_prompt_addition: string; description: string } | null {
  const clean = steps.map(s => String(s).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 12).map(s => s.slice(0, 300))
  if (clean.length === 0) return null
  const t = scope.taught
  return {
    data_scope: { taught: { ...t, steps: clean } },
    system_prompt_addition: taughtInstructions({ name, slash: t.slash, steps: clean }),
    description: ('Taught by you · /' + t.slash + ' · ' + clean.length + ' step' + (clean.length === 1 ? '' : 's')).slice(0, 200),
  }
}
