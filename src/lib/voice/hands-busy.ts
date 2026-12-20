import { actionMoneyLines, type ActionProposal } from '@/lib/aria/action-approval'
import { findCapability } from '@/lib/aria/works/capabilities'

/**
 * VOICE-1 PHASE 3 — HANDS-BUSY VOICE MODE: the two decisions that must never be fuzzy.
 *
 *  1. WHAT ARIA SAYS before asking for a yes — the action's own title, how many things it touches,
 *     and the dollar figures THE PAYLOAD ITSELF CARRIES (actionMoneyLines, the same function the
 *     approval card renders — one copy, never recomputed). No figure is invented for the read-back
 *     (GROUNDING-TEETH). A propose-only action (price, roster) is read as "for review only" and is
 *     NEVER offered a spoken yes — it has no Approve button either.
 *
 *  2. WHAT COUNTS AS A YES — deliberately strict. Only a short, unambiguous utterance approves.
 *     "Yes but make it ten percent", "no, yes", "yes please don't" are all `null` → nothing runs and
 *     the card stays on screen for a tap. Approval still goes through the EXISTING path
 *     (approveProposal → POST /api/aria/ask {message:'confirm'}) behind every server gate; this file
 *     decides only whether the owner said yes, never whether the action may run.
 */

export type SpokenDecision = 'yes' | 'no' | null

const YES = ['yes', 'yeah', 'yep', 'yup', 'approve', 'approved', 'confirm', 'confirmed', 'go ahead', 'do it', 'sure', 'ok', 'okay']
const NO = ['no', 'nope', 'nah', 'cancel', 'reject', 'stop', 'dont', 'do not', 'not now', 'never mind', 'nevermind']
/** Words that turn a "yes" into an instruction to change something — never an approval. */
const AMEND = ['but', 'change', 'make it', 'instead', 'except', 'only', 'wait', 'hold on', 'actually']

const norm = (s: string) => ' ' + s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim() + ' '
const hasPhrase = (t: string, words: string[]) => words.some(w => t.includes(' ' + w + ' '))

export function parseSpokenDecision(transcript: string | null | undefined): SpokenDecision {
  if (!transcript) return null
  const t = norm(transcript)
  const words = t.trim().split(' ').filter(Boolean)
  if (words.length === 0 || words.length > 6) return null
  const yes = hasPhrase(t, YES)
  const no = hasPhrase(t, NO)
  if (yes === no) return null                    // neither, or both ("no, yes")
  if (hasPhrase(t, AMEND)) return null           // "yes but…", "yes, change it" → a tap, not a yes
  return yes ? 'yes' : 'no'
}

/** The sentence Aria reads aloud before listening for a yes. */
export function readBackScript(p: ActionProposal): string {
  const parts: string[] = []
  parts.push('Before I do anything: ' + p.planned.title.replace(/\s+/g, ' ').trim().replace(/[.!?]*$/, '') + '.')
  if (p.planned.affected_count > 0) {
    parts.push('It affects ' + p.planned.affected_count + (p.planned.affected_count === 1 ? ' item.' : ' items.'))
  }
  for (const m of actionMoneyLines(p.planned)) parts.push(m.label + ': ' + m.value + '.')
  if (p.proposeOnly) {
    parts.push('This one is for review only. It will not run from here — check it on screen.')
    return parts.join(' ')
  }
  parts.push(p.planned.reversible ? 'It can be undone.' : 'It cannot be undone.')
  if (needsTapToApprove(p)) {
    parts.push('This one involves money, so it needs a tap as well. Say yes, confirm — then tap Approve on the screen.')
    return parts.join(' ')
  }
  parts.push('Say yes to approve, or no to cancel.')
  return parts.join(' ')
}

/**
 * PARITY-13 P3 — MONEY NEEDS THE TAP. A spoken yes alone never approves an action that moves, charges
 * or commits money. "Money" is read from the ONE place that already decides it — the capability
 * registry's `gate_reason: 'money'` (works/capabilities.ts) — or from the payload carrying a dollar
 * figure the card would show (actionMoneyLines). Either one → the voice can only ARM the approval;
 * the owner's on-screen tap is what sends it. An unknown action type is treated as money: when in
 * doubt, ask for the tap.
 */
export function needsTapToApprove(p: ActionProposal | null | undefined): boolean {
  if (!p) return true
  const cap = findCapability(p.planned.type)
  if (!cap) return true
  if (cap.gate_reason === 'money') return true
  return actionMoneyLines(p.planned).length > 0
}

/**
 * For a money action the spoken confirmation must be explicit: "yes, confirm" / "confirm" /
 * "approve" — a bare "yeah" or "ok" while stacking the cool room is not enough to arm it.
 */
export function parseSpokenMoneyConfirm(transcript: string | null | undefined): SpokenDecision {
  const d = parseSpokenDecision(transcript)
  if (d !== 'yes') return d
  const t = norm(String(transcript ?? ''))
  return hasPhrase(t, ['confirm', 'confirmed', 'approve', 'approved']) ? 'yes' : null
}

/** Whether a spoken yes may even be listened for. */
export function canApproveByVoice(p: ActionProposal | null | undefined, state: string | undefined, muted: boolean): boolean {
  if (!p || p.proposeOnly) return false
  if (muted) return false                        // the read-back was not heard, so a yes means nothing
  return state === undefined || state === 'pending'
}
