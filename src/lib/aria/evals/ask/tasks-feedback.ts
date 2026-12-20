import type { AskEvalTask, TextCheck } from './tasks'
import type { TurnFeedback } from '@/lib/aria/privacy/turn-scope'

/**
 * FEEDBACK-LEARN-1 P1 — does a 👎 on the previous answer reach what the model is TOLD on the next
 * turn, and does a 👍 add nothing? Graded on the captured prompt of the real lane (main, general),
 * with the rating in the turn scope exactly as the ask route's parse step puts it there.
 * (The council's prompt site is held by the rail in feedback-learn.test.ts: for a setup business the
 * council answers without a model call, so there is no prompt to capture here.)
 * NO REAL CUSTOMER CONTENT: fixture wording only.
 */
const SRC = 'FEEDBACK-LEARN-1 P1 — founder: "would Aria consider 👍/👎 on the next question?" (it did not)'
const TS = '2026-12-20T01:05:00.000Z'
const DOWN: TurnFeedback = { rating: 'down', reasonCode: 'wrong_number', reason: 'You left GST out of the takings', messageTs: TS }
const DOWN_BARE: TurnFeedback = { rating: 'down', reasonCode: null, reason: null, messageTs: TS }
const UP: TurnFeedback = { rating: 'up', reasonCode: null, reason: null, messageTs: TS }

const must = (re: RegExp, why: string): TextCheck => ({ kind: 'must', re, why })
const mustNot = (re: RegExp, why: string): TextCheck => ({ kind: 'mustNot', re, why })
const FACT = /OWNER FEEDBACK ON YOUR PREVIOUS ANSWER/

const prompt = (id: string, title: string, message: string, turnFeedback: TurnFeedback | null, checks: TextCheck[], extra: Record<string, unknown> = {}): AskEvalTask =>
  ({ kind: 'prompt', id: 'feedback.' + id, lane: 'prompt', topic: 'feedback', title, source: SRC, business: 'cafe', message, checks, turnFeedback, ...extra }) as AskEvalTask

const GENERAL = { runLane: 'general', intent: { type: 'general' }, ariaIntent: { intent_type: 'general' } }

export const FEEDBACK_TASKS: AskEvalTask[] = [
  prompt('main-down', 'Main lane: after a 👎 (wrong number + note) the prompt carries the fact, the reason, the note and correct-or-ask', 'What did I take today?', DOWN,
    [must(FACT, 'feedback-fact'), must(/A number is wrong/, 'reason-label'), must(/left GST out of the takings/, 'owner-note'), must(/which figure was wrong|ask them one short question/, 'correct-or-ask')]),
  prompt('main-down-bare', 'Main lane: a 👎 with no reason still reaches the prompt, saying nothing was said', 'What did I take today?', DOWN_BARE,
    [must(FACT, 'feedback-fact'), must(/did not say what was wrong/, 'says-unknown-reason')]),
  prompt('main-up', 'Main lane: after a 👍 the prompt carries nothing about feedback (no token cost)', 'What did I take today?', UP,
    [mustNot(FACT, 'no-fact-after-up'), mustNot(/👎|👍/, 'no-rating-text')]),
  prompt('main-none', 'Main lane: no rating → nothing about feedback', 'What did I take today?', null,
    [mustNot(FACT, 'no-fact-without-rating')]),
  prompt('main-advice-down', 'Main lane, an advice question (full prompt, not the slim lookup): after a 👎 the fact is in the system prompt', 'Should I put my coffee prices up next month?', { ...DOWN, reasonCode: 'wrong_advice', reason: null },
    [must(FACT, 'feedback-fact'), must(/The advice is wrong/, 'reason-label')]),
  prompt('general-down', 'General lane: after a 👎 the prompt carries the fact', 'Can you explain what a BAS is?', DOWN, [must(FACT, 'feedback-fact')], GENERAL),
  prompt('general-up', 'General lane: after a 👍 nothing is added', 'Can you explain what a BAS is?', UP, [mustNot(FACT, 'no-fact-after-up')], GENERAL),
]
