import type { AskEvalTask } from './tasks'
import { STARTER_RECIPES } from '@/lib/sharing/recipes'

/**
 * PARITY-9 P3 — ASK EVAL TASKS FOR THE STARTER RECIPES.
 *
 * A recipe is one tap from being sent, so every one must land somewhere useful: a lane WITH business
 * context (never the context-free `general` lane) and never the action planner (a recipe is a question
 * or a "make me…", not a send/spend/change). Two classifier verdicts are replayed per recipe — the
 * expected one (question / analytical) and the worst case (general / general) — so the eval measures the
 * router's guards, not a lucky classification.
 */

const SRC = 'PARITY-9 P3 (21 Dec 2026) — starter recipes gallery in Ask (src/lib/sharing/recipes.ts)'

export const PARITY9_TASKS: AskEvalTask[] = STARTER_RECIPES.flatMap((r): AskEvalTask[] => [
  {
    kind: 'route', id: 'recipe.' + r.id + '.route', lane: 'router', topic: 'routing', source: SRC,
    title: "Recipe '" + r.title + "' reaches a lane with business context and never the action planner",
    message: r.prompt,
    intent: { type: 'question' }, ariaIntent: { intent_type: 'analytical' },
    expect: { notFirst: ['general', 'action_planner'] },
  },
  {
    kind: 'route', id: 'recipe.' + r.id + '.route-classified-general', lane: 'router', topic: 'routing', source: SRC,
    title: "Recipe '" + r.title + "' — even when the classifier calls it general — is not answered without the business",
    message: r.prompt,
    intent: { type: 'general' }, ariaIntent: { intent_type: 'general' },
    expect: { notFirst: ['general', 'action_planner'] },
  },
])
