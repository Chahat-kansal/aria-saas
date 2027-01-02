/**
 * M17 · BRAIN-1 PHASE 3 — THE `background_task` LANE, WRAPPED.
 *
 * Moved from `src/app/api/aria/ask/route.ts:1008–1057`. Queues the work and returns immediately. Falls through on a queue failure.
 *
 * ⚠️ MOVED, NOT REWRITTEN. The body below is the lane's own lines. The only edits are the ones the
 * spine requires:
 *   · `return NextResponse.json(X)`  →  `return makeTurnResult('background_task', X)`
 *   · the lane's locally-declared routing regexes read `understanding.features` instead, because
 *     stage 1 already computed them from byte-identical patterns (see pipeline/features.ts)
 *   · falling off the end is now `return null` — an explicit DECLINE, which is what the original
 *     `try/catch → fall through` and `if (…)` -not-taken did implicitly
 *
 * Nothing else changed: not the order of operations, not an error message, not a comment.
 */
import { makeTurnResult } from '../pipeline/types'
import type { StrategyFn } from '../pipeline/run-turn'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { waitUntil } from '@vercel/functions'
import { recordEvent } from '@/lib/moat/recordEvent'
import { upsertConversation, provenanceTail } from '../pipeline/turn-persistence'
import { parseScheduleRequest } from '@/lib/aria/proactive/schedule'
import { parseWatchRequest } from '@/lib/aria/watchers/parse'
import { parseRoleRequest } from '@/lib/aria/agents/roles'

export const backgroundTaskStrategy: StrategyFn = async ({ input, understanding, grounding }) => {
  const { bid, userId, message, conversationId } = input
  const { features } = understanding

  // PARITY-12 P2 — A SCHEDULE SAID IN CHAT. One standing job in aria_user_tasks (the store the Jobs tab's
  // STANDING list and standing-jobs-scan already use), at the venue's wall-clock time. Nothing runs now;
  // nothing is ever SENT by it beyond the owner's own notification — a draft is prepared, not sent.
  // OTHER-AI-45 P4 — A NAMED ROLE ("hire a closer"): one standing job that runs a built-in job skill at the
  // venue's hour (spec.kind 'role_skill', fired by standing-jobs-scan). Drafts and proposals only, never sent.
  const roleAsk = parseRoleRequest(message)
  if (roleAsk) {
    const { hireRole } = await import('@/lib/aria/agents/hire')
    // M45 — hiring is the owner's, or a manager's they linked. Anyone else who can open Ask is told so.
    const { resolveMembership } = await import('@/lib/access/membership')
    const hired = userId && !(await resolveMembership(userId, bid))
      ? { ok: false, when: '', reply: 'Only the owner or a manager can hire an agent. Nothing was set up.' }
      : await hireRole(bid, roleAsk.role, roleAsk.schedule, message)
    const convId = await upsertConversation(bid, userId, conversationId, message, hired.reply, 'background_task', ...provenanceTail(grounding, input.branchIntent)).catch(() => conversationId)
    return makeTurnResult('background_task', {
      response: hired.reply,
      conversation_id: convId ?? conversationId,
      intent: 'background_task',
      blocks: hired.ok ? [{ type: 'task_plan', title: roleAsk.role.name, steps: [{ label: roleAsk.role.duty.slice(0, 100), status: 'done', detail: hired.when }], estimated_seconds: 0 } as import('@/lib/aria/ask-types').AskBlock] : [],
      followups: [],
      used_council: false,
      cost_usd_cents: 0,
      downloads: null,
      action: null,
      tool_calls: [],
    })
  }

  const sched = parseScheduleRequest(message)
  if (sched) {
    const { data: row, error: schedErr } = await supabaseAdmin.from('aria_user_tasks').insert({
      business_id: bid,
      title: sched.task.slice(0, 120),
      task_prompt: sched.task,
      status: 'done',
      schedule: sched.schedule,
      enabled: true,
      created_by: 'owner',
      notify_email: true,
      spec: { kind: sched.kind, draft: sched.draft, cadence_label: sched.label, said: message.slice(0, 400) },
      steps: [{ label: 'Scheduled ' + sched.label, state: 'done' }],
    }).select('id').maybeSingle()
    if (schedErr || !row) {
      // WALL 6 — never tell the owner something is scheduled when the row did not save.
      console.error('[aria/ask] schedule INSERT failed:', schedErr?.message ?? 'no row')
    } else {
      await recordEvent({ business_id: bid, entity_type: 'job', entity_id: row.id as string, event_type: 'job_created', actor: 'owner' })
      const reply = 'Done — I’ll ' + (sched.kind === 'prepared_draft' ? 'prepare that' : 'do that') + ' ' + sched.label
        + ' (your venue’s time). ' + (sched.kind === 'prepared_draft' ? 'It lands in Decisions as a draft for you to approve — I never send it. ' : '')
        + 'You can pause or change it in [Jobs → Standing](/owner?to=jobs).'
      const convId = await upsertConversation(bid, userId, conversationId, message, reply, 'background_task', ...provenanceTail(grounding, input.branchIntent)).catch(() => conversationId)
      return makeTurnResult('background_task', {
        response: reply,
        conversation_id: convId ?? conversationId,
        intent: 'background_task',
        blocks: [{ type: 'task_plan', title: 'Scheduled', steps: [{ label: sched.task.slice(0, 100), status: 'done', detail: sched.label }], estimated_seconds: 0 } as import('@/lib/aria/ask-types').AskBlock],
        followups: [],
        used_council: false,
        cost_usd_cents: 0,
        downloads: null,
        action: null,
        tool_calls: [],
      })
    }
  }

  // OTHER-AI-45 P2 — A WATCHER SAID IN CHAT ("when oat milk drops below par, tell me"). One row in the existing
  // aria_condition_alerts store, checked every hour by proactive-tick → checkConditionAlerts(). It only ever
  // tells the OWNER (their own channels); it sends nothing to anyone else, spends nothing, changes nothing.
  const watch = !sched ? parseWatchRequest(message) : null
  if (watch) {
    const { createWatcher } = await import('@/lib/aria/watchers/create')
    const made = await createWatcher(bid, watch, message)
    const convId = await upsertConversation(bid, userId, conversationId, message, made.reply, 'background_task', ...provenanceTail(grounding, input.branchIntent)).catch(() => conversationId)
    return makeTurnResult('background_task', {
      response: made.reply,
      conversation_id: convId ?? conversationId,
      intent: 'background_task',
      blocks: made.ok ? [{ type: 'task_plan', title: 'Watching', steps: [{ label: made.label, status: 'done', detail: 'Checked every hour' }], estimated_seconds: 0 } as import('@/lib/aria/ask-types').AskBlock] : [],
      followups: [],
      used_council: false,
      cost_usd_cents: 0,
      downloads: null,
      action: null,
      tool_calls: [],
    })
  }

  if (features.isBackgroundTask) {
    try {
      const { data: taskRow, error: taskErr } = await supabaseAdmin.from('aria_user_tasks').insert({
        business_id: bid,
        title: message.slice(0, 120),
        task_prompt: message,
        status: 'queued',
        notify_email: true,
      }).select('id').maybeSingle()
      // WALL 6 — a failed INSERT leaves taskId undefined, the job is never dispatched, and the
      // owner is told "working on it in the background" for work that does not exist.
      if (taskErr) console.error('[aria/ask] background task INSERT failed:', taskErr.message)
      const taskId = taskRow?.id
      if (taskId) {
        // OWNER-APP PH-2, Part B — job_created event, at the actual creation point (not inside
        // process-user-task, which only ever sees an already-created row).
        await recordEvent({ business_id: bid, entity_type: 'job', entity_id: taskId, event_type: 'job_created', actor: 'owner' })
        const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
        const cronSec = process.env.CRON_SECRET ?? ''
        waitUntil(
          fetch(appUrl + '/api/aria/process-user-task', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-cron-secret': cronSec },
            body: JSON.stringify({ task_id: taskId, business_id: bid }),
          }).catch(() => {}),
        )
      }
      const bgPlanBlock: import('@/lib/aria/ask-types').AskBlock = {
        type: 'task_plan',
        title: 'Working on it in the background',
        steps: [
          { label: message.slice(0, 100), status: 'running', detail: 'Aria is processing this — check back in a few minutes' },
        ],
        estimated_seconds: 120,
      }
      const bgConvId = await upsertConversation(bid, userId, conversationId, message, 'Working on it in the background — I\'ll notify you when done.', 'background_task', ...provenanceTail(grounding, input.branchIntent)).catch(() => conversationId)
      return makeTurnResult('background_task', {
        response: 'Working on it in the background — I\'ll notify you when done.',
        conversation_id: bgConvId ?? conversationId,
        intent: 'background_task',
        blocks: [bgPlanBlock],
        followups: [],
        used_council: false,
        cost_usd_cents: 0,
        downloads: null,
        action: null,
        tool_calls: [],
      })
    } catch (bgErr) {
      console.error('[aria/ask] background task queue failed, falling through:', (bgErr as Error).message)
    }
  }

  // Nothing in this lane claimed the turn — DECLINE, and the spine offers the next
  // candidate. This is the `fall through` the original expressed by simply running on.
  return null
}
