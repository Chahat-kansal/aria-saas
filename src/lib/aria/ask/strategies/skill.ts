/**
 * PARITY-10 P1 — THE `skill` LANE. `/bas`, `/order`, `/roster`, `/menu`, `/close`, `/reviews`.
 *
 * Runs a built-in job skill's CODE runner (src/lib/aria/skills/runners.ts): no model call, $0, every
 * figure recorded in the turn's evidence ledger. BAS prep additionally starts its worksheet through the
 * BRAIN-8 artifact engine, fed the skill's own figures as the ledger (so the file shows the same numbers
 * the chat did), exactly the way the deliverable lane starts an artifact.
 *
 * P2 adds teach-a-job ("save this as a skill") and P4 adds the permission + role gate here.
 *
 * DECLINES (returns null, the next lane answers) when the message is not a known job slash — an owner's
 * taught skill is run by the main lane with its steps (main.ts), which has the tools a free-form job needs.
 *
 * A runner that FAILS answers honestly with what failed. It never falls through to a model, which would
 * answer the same request with figures nobody computed.
 */
import { waitUntil } from '@vercel/functions'
import { makeTurnResult } from '../pipeline/types'
import type { StrategyFn } from '../pipeline/run-turn'
import { upsertConversation, provenanceTail } from '../pipeline/turn-persistence'
import { findJobSkill, slashOf, jobSkillCard } from '@/lib/aria/skills/registry'
import { TEACH_RE, naturalSkillSlug } from '@/lib/aria/skills/invoke'
import type { JobSkill, SkillRunOutput } from '@/lib/aria/skills/types'

/** The figures as one flat object — the ledger row's result and the artifact ledger's evidence row. */
export function skillFigureRecord(out: SkillRunOutput): Record<string, number | null> {
  return Object.fromEntries(out.figures.map(f => [f.key, f.value]))
}

/** Run a job skill for this business; the one entry point the lane and the run_skill tool share. */
export async function runJobSkill(skill: JobSkill, businessId: string, message: string, now = new Date()): Promise<SkillRunOutput> {
  const { resolveBusinessTimezone } = await import('@/lib/aria/business-timezone')
  const tz = await resolveBusinessTimezone(businessId)
  const { isPracticeRun } = await import('@/lib/aria/agents/job-scope')
  return skill.run({ businessId, tz, now, message, ...(isPracticeRun() ? { practice: true } : {}) })
}

/** Persist the turn and return the lane's result — the shape every skill exit shares. */
async function answer(input: Parameters<StrategyFn>[0]['input'], grounding: Parameters<StrategyFn>[0]['grounding'], response: string, extra: Record<string, unknown>) {
  let savedConvId = input.conversationId
  try {
    savedConvId = await upsertConversation(input.bid, input.userId, input.conversationId, input.message, response, 'skill', ...provenanceTail(grounding, input.branchIntent))
  } catch (e) {
    console.error('[aria/ask] upsertConversation failed (skill):', (e as Error).message)
  }
  return makeTurnResult('skill', { response, conversation_id: savedConvId ?? input.conversationId, intent: 'skill', action: null, cost_usd_cents: 0, tool_calls: [], used_council: false, ...extra, served_by: 'skill' })
}

/**
 * PARITY-10 P2 — "save this as a skill": the chat's own turns become the steps. Saved straight away: it is
 * Aria-internal configuration the owner asked for in so many words, it sends/spends/changes nothing, and it
 * is edited or deleted on the Skills sheet.
 */
async function teach(c: Parameters<StrategyFn>[0]) {
  const { input, grounding } = c
  const { bid, message, conversationId } = input
  const { composeTaughtSkill, readConversationTurns, saveTaughtSkill } = await import('@/lib/aria/skills/taught')
  let history: Array<{ role: string; content: string; superseded_at?: string | null }> = []
  try {
    history = conversationId ? await readConversationTurns(bid, conversationId) : []
  } catch (e) {
    console.error('[aria/ask] teach: conversation read failed:', (e as Error).message)
    return answer(input, grounding, "I couldn't read this chat to learn the job from it just now — nothing was saved. Try again in a minute.", {})
  }
  if (history.length === 0) history = input.clientMessages
  const spec = composeTaughtSkill(message, history)
  if (!spec) {
    return answer(input, grounding, 'There’s nothing in this chat to learn from yet. Do the job with me once — for example `/order`, then tell me what you change — and then say "save this as a skill".', {})
  }
  let saved: Awaited<ReturnType<typeof saveTaughtSkill>>
  try {
    saved = await saveTaughtSkill(bid, spec, conversationId)
  } catch (e) {
    console.error('[aria/ask] teach: save failed:', (e as Error).message)
    return answer(input, grounding, "I couldn't save that skill just now — nothing was saved. Try again in a minute.", {})
  }
  if (!saved.ok) return answer(input, grounding, saved.reason, {})
  const text = [`Saved **${spec.name}** as a skill. Run it any time with **/${saved.slash}**.`, '', 'Steps, in your words:', ...spec.steps.map((st, i) => `${i + 1}. ${st}`), '', 'Change the steps in plain words on the Skills sheet. When it runs, anything that would send, spend or change stock, prices or the roster comes back as a proposal for you to approve.'].join('\n')
  return answer(input, grounding, text, { taught_skill: { id: saved.id, name: spec.name, slash: saved.slash, steps: spec.steps } })
}

export const skillStrategy: StrategyFn = async (c) => {
  const { input, grounding, ledger } = c
  const { bid, userId, message, conversationId } = input
  // OTHER-AI-45 P1 — a plain-words ask for /saved or /regulars resolves to that skill's slash.
  const slug = slashOf(message) ?? naturalSkillSlug(message)
  if (!slashOf(message) && TEACH_RE.test(message)) return teach(c)
  let skill = findJobSkill(slug)
  // PARITY-10 P2 — an owner-taught skill whose job starts from a built-in (e.g. their own Monday order on
  // top of /order): the built-in's runner runs, then their steps are listed with it. A taught skill with no
  // built-in base DECLINES here — the main lane runs it with its steps and full tools (main.ts §4b).
  let taughtSteps: string[] | null = null
  let taughtName: string | null = null
  if (!skill && slug) {
    try {
      const { findTaughtSkill } = await import('@/lib/aria/skills/taught')
      const row = await findTaughtSkill(bid, slug)
      const base = row?.data_scope?.taught.base ?? null
      if (row && base) { skill = findJobSkill(base); taughtSteps = row.data_scope!.taught.steps; taughtName = row.name }
    } catch (e) { console.error('[aria/ask] taught skill lookup failed (main lane answers):', (e as Error).message) }
  }
  if (!skill) return null

  // PARITY-10 P4 — the owner's setting for skills ("Never" switches them off) and the asker's role: a staff
  // member runs a job only if their role has the job's permission (e.g. Roster needs can_manage_staff).
  try {
    const { makeTurnToolGate, askerRole, roleAllows } = await import('@/lib/aria/permissions')
    const blocked = await makeTurnToolGate(bid, null)('run_skill')
    if (blocked?.blocked_by_owner_setting) return answer(input, grounding, `Job skills are switched off on Aria's toolkit page, so I didn't run **${skill.name}**.`, { skill: jobSkillCard(skill) })
    if (blocked?.requires_confirmation && !/\b(go ahead|yes|run it)\b/i.test(message)) return answer(input, grounding, `You asked me to check before running a job skill. Run **${skill.name}** now? Send \`/${skill.slash} go ahead\` and I will.`, { skill: jobSkillCard(skill) })
    const role = userId ? await askerRole(bid, userId) : null
    if (role && role !== 'owner' && !(await roleAllows(bid, role, skill.roleFlag))) {
      return answer(input, grounding, `Your role can't run **${skill.name}** — ask the owner. (It needs the "${skill.roleFlag.replace(/^can_/, '').replace(/_/g, ' ')}" permission.)`, { skill: jobSkillCard(skill) })
    }
  } catch (e) {
    console.error('[aria/ask] skill permission check failed:', (e as Error).message)
    return answer(input, grounding, `I couldn't check permissions for **${skill.name}** just now, so I didn't run it. Try again in a minute.`, { skill: jobSkillCard(skill) })
  }

  let out: SkillRunOutput
  try {
    out = await runJobSkill(skill, bid, message)
  } catch (e) {
    console.error('[aria/ask] skill ' + skill.id + ' failed:', (e as Error).message)
    const text = `I couldn't finish **${skill.name}** just now — reading your records failed (${(e as Error).message.slice(0, 160)}). Nothing was changed. Try again in a minute.`
    return makeTurnResult('skill', { response: text, conversation_id: conversationId, intent: 'skill', action: null, cost_usd_cents: 0, skill: jobSkillCard(skill), served_by: 'skill' })
  }

  const computedAt = new Date().toISOString()
  ledger?.record({
    sourceId: 'skill:' + skill.id,
    toolName: 'skill_' + skill.id,
    params: { skill: skill.id },
    result: skillFigureRecord(out),
    rowCount: Object.values(out.rowsRead).reduce((s, n) => s + n, 0),
    computedAt,
  })

  let response = out.text
  if (taughtSteps) response = `**${taughtName}** — your steps on top of ${skill.name}:\n` + taughtSteps.map((st, i) => `${i + 1}. ${st}`).join('\n') + '\n\n' + response
  let deliverable: Record<string, unknown> | null = null
  if (out.artifact) {
    try {
      const { generateArtifact, startArtifact } = await import('@/lib/artifacts/engine')
      const { defaultLedgerSources } = await import('@/lib/artifacts/data-ledger')
      const art = out.artifact
      const artifactId = await startArtifact({ businessId: bid, userId: userId ?? null, conversationId: conversationId ?? null, request: art.request, kind: art.kind, title: art.title })
      const evidence = [{ source_id: 'skill_' + skill.id, tool_name: 'skill_' + skill.id, result: skillFigureRecord(out), computed_at: computedAt }]
      const sources = { ...defaultLedgerSources(bid, conversationId ?? null), conversationEvidence: async () => evidence }
      waitUntil(generateArtifact(artifactId, { businessId: bid, userId: userId ?? null, conversationId: conversationId ?? null, request: art.request, kind: art.kind }, { ledgerSources: sources }).then(() => undefined))
      response += '\n\nMaking the downloadable worksheet now — it appears here when it is ready.\n\n[DELIVERABLE:' + artifactId + ']'
      deliverable = { id: artifactId, kind: art.kind, title: art.title, html: '', artifact: true }
    } catch (e) {
      // The figures above stand on their own; only the file is missing, and the owner is told.
      console.error('[aria/ask] skill worksheet start failed:', (e as Error).message)
      response += '\n\n(The downloadable worksheet could not be started this time — the figures above are complete.)'
    }
  }

  let savedConvId = conversationId
  try {
    savedConvId = await upsertConversation(bid, userId, conversationId, message, response, 'skill', ...provenanceTail(grounding, input.branchIntent))
  } catch (e) {
    console.error('[aria/ask] upsertConversation failed (skill):', (e as Error).message)
  }

  return makeTurnResult('skill', {
    response,
    conversation_id: savedConvId ?? conversationId,
    intent: 'skill',
    action: null,
    cost_usd_cents: 0,
    tool_calls: [],
    used_council: false,
    ...(deliverable ? { deliverable } : {}),
    skill: jobSkillCard(skill),
    ...(out.proposal ? { skill_proposal: out.proposal } : {}),
    served_by: 'skill',
  })
}
