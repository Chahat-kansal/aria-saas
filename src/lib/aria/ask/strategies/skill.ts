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
import type { JobSkill, SkillRunOutput } from '@/lib/aria/skills/types'

/** The figures as one flat object — the ledger row's result and the artifact ledger's evidence row. */
export function skillFigureRecord(out: SkillRunOutput): Record<string, number | null> {
  return Object.fromEntries(out.figures.map(f => [f.key, f.value]))
}

/** Run a job skill for this business; the one entry point the lane and the run_skill tool share. */
export async function runJobSkill(skill: JobSkill, businessId: string, message: string, now = new Date()): Promise<SkillRunOutput> {
  const { resolveBusinessTimezone } = await import('@/lib/aria/business-timezone')
  const tz = await resolveBusinessTimezone(businessId)
  return skill.run({ businessId, tz, now, message })
}

export const skillStrategy: StrategyFn = async ({ input, grounding, ledger }) => {
  const { bid, userId, message, conversationId } = input
  const skill = findJobSkill(slashOf(message))
  if (!skill) return null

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
