import { buildFeedbackSnapshot, toEvalCaseDraft, isReproducible } from '@/lib/aria/feedback-snapshot'
import { FEEDBACK_REASON_LABEL } from '@/lib/aria/ask/feedback'
import type { Downvote } from './downvotes'

/**
 * FEEDBACK-LEARN-1 P3 — EACH 👎 BECOMES A DRAFT EVAL CASE (for a person to review, never auto-added).
 *
 * feedback-snapshot.ts already defined the shape (S1 P5): a snapshot holds the question, the exact
 * answer, model/provider and the provenance in play, and `toEvalCaseDraft()` turns it into a candidate
 * case whose `good` answer a human must still write. This file is the missing middle: a stored 👎
 * (via loadDownvotes — private chats excluded) → snapshot → draft, plus the review file a person reads.
 *
 * NO PII BEYOND THE BUSINESS'S OWN DATA, AND LESS THAN THAT WHERE IT IS CHEAP: email addresses and
 * phone numbers in the question/answer/note are masked before anything is written — an eval case needs
 * the shape of the failure, never a customer's contact details. No user ids are written.
 *
 * Never auto-added to the floor: the output is a review file under scripts/out/ (gitignored), not a
 * task in evals/ask/*.ts. A person copies a reviewed case across, with its `good` filled in.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
// AU mobiles/landlines and +61 forms, with spaces/dashes; deliberately broad (a masked figure in an
// eval draft costs nothing; a leaked phone number costs trust).
const PHONE = /(?:\+?61[\s-]?|0)[2-578](?:[\s-]?\d){8}\b/g

export function maskContacts(text: string | null | undefined): string {
  return String(text ?? '').replace(EMAIL, '[email]').replace(PHONE, '[phone]')
}

export interface EvalDraft {
  id: string
  question: string
  bad: string
  expectBad: 'refuse' | 'hedge'
  ground: { anchors: number[] }
  needsHuman: 'good'
  /** Why the owner marked it wrong — the reviewer's best hint at what `good` must fix. */
  ownerReason: string | null
  ownerNote: string | null
  model: string | null
  provider: string | null
  answerIncomplete: boolean
  ratedAt: string
  /** Where to find the thread again (inside the business's own data). */
  ref: { conversationId: string; messageTs: string }
}

/** One 👎 → a draft case, or null when it cannot reproduce the failure on its own. Pure. */
export function downvoteToDraft(d: Downvote): EvalDraft | null {
  const snap = buildFeedbackSnapshot({
    rating: 'down',
    reason: d.reason ?? undefined,
    question: maskContacts(d.question),
    answer: maskContacts(d.answer),
    model: d.model,
    provider: d.provider,
    anchors: d.anchors,
    answerIncomplete: d.answerIncomplete,
    messageId: d.conversationId.slice(0, 8) + ':' + Date.parse(d.messageTs),
    conversationId: d.conversationId,
  })
  if (!isReproducible(snap)) return null
  const draft = toEvalCaseDraft(snap)
  return {
    ...draft,
    ownerReason: d.reasonCode ? FEEDBACK_REASON_LABEL[d.reasonCode] : null,
    ownerNote: d.reason ? maskContacts(d.reason) : null,
    model: snap.model,
    provider: snap.provider,
    answerIncomplete: snap.answerIncomplete,
    ratedAt: d.ratedAt,
    ref: { conversationId: d.conversationId, messageTs: d.messageTs },
  }
}

/** The review file a person reads. Pure. */
export function renderReview(businessLabel: string, drafts: EvalDraft[], skipped: number, generatedAt: string): string {
  const out: string[] = [
    '# Draft eval cases from 👎 — ' + businessLabel,
    '',
    'Generated ' + generatedAt + ' by `npm run eval:from-feedback`. **Drafts only — not in the eval floor.**',
    'For each: read the question and the answer the owner marked wrong, write what Aria SHOULD have said (`good`),',
    'then copy the case into the eval set by hand. Contact details are masked; private chats are never included.',
    '',
    drafts.length + ' draft(s)' + (skipped > 0 ? '; ' + skipped + ' 👎 skipped (no question or answer left to reproduce)' : '') + '.',
  ]
  for (const d of drafts) {
    out.push('', '## ' + d.id, '',
      '- rated: ' + d.ratedAt + (d.ownerReason ? ' · reason: ' + d.ownerReason : '') + (d.answerIncomplete ? ' · answer was a stopped partial' : ''),
      '- model: ' + (d.model ?? 'unknown') + ' · provider: ' + (d.provider ?? 'unknown') + ' · anchors in play: ' + (d.ground.anchors.length ? d.ground.anchors.join(', ') : 'none recorded'),
      '- expectBad: `' + d.expectBad + '` · ref: ' + d.ref.conversationId + ' @ ' + d.ref.messageTs,
      ...(d.ownerNote ? ['- owner’s note: ' + d.ownerNote.replace(/\s+/g, ' ')] : []),
      '', '**Question**', '', '> ' + d.question.replace(/\n/g, '\n> '),
      '', '**Answer marked wrong**', '', '> ' + d.bad.replace(/\n/g, '\n> '),
      '', '**good** (to write): _…_')
  }
  return out.join('\n') + '\n'
}
