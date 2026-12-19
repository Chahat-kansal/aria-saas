/**
 * PARITY-2A PHASE 4 — "HOW ARIA TALKS TO ME": Short / Normal / Detailed (report row A16).
 *
 * Saved per user per DEVICE (localStorage): an owner reads short answers on the phone at the
 * counter and wants the full working on the laptop at night. Sent with every question as
 * `talk_style`; the answering lanes add ONE fact line to their prompt. No new model call, no new
 * model, no extra tokens beyond the line itself.
 *
 * ⚠️ RULE 19 — the line states the FACT (what the owner chose and why), not a prohibition. And it
 * never outranks a safety or grounding rule: it is appended after them, and it says so.
 *
 * 'normal' adds nothing at all — the prompt is byte-identical to before this phase.
 */

export type TalkStyle = 'short' | 'normal' | 'detailed'
export const TALK_STYLES: ReadonlyArray<{ id: TalkStyle; label: string }> = [
  { id: 'short', label: 'Short' },
  { id: 'normal', label: 'Normal' },
  { id: 'detailed', label: 'Detailed' },
]

/** Anything unrecognised — including a cached client that never sends the field — is 'normal'. */
export function parseTalkStyle(v: unknown): TalkStyle {
  return v === 'short' || v === 'detailed' ? v : 'normal'
}

export function talkStyleFact(style: TalkStyle | undefined | null): string {
  switch (style) {
    case 'short':
      return '\n\nOWNER\'S CHOSEN ANSWER LENGTH: SHORT. The owner set Ask Aria to short answers on this device — they read '
        + 'between customers, often on a phone. Lead with the answer and the one figure that matters, in one to three '
        + 'sentences; add a chart or table only when they asked for one. Every grounding and safety rule above still applies.'
    case 'detailed':
      return '\n\nOWNER\'S CHOSEN ANSWER LENGTH: DETAILED. The owner set Ask Aria to detailed answers on this device — they '
        + 'want the working: the figures behind the answer, how they compare, the reasoning, and what to watch next. Where '
        + 'a rule above asks for a short reply to a plain lookup, detail means showing the figures behind it, not padding. '
        + 'Every grounding and safety rule above still applies — detail never means estimating a figure you do not have.'
    default:
      return ''
  }
}

const KEY = 'aria.talkStyle.v1'

/** Client only. A storage that will not read (private mode, quota) is 'normal', never an error. */
export function readTalkStyle(): TalkStyle {
  try {
    if (typeof window === 'undefined') return 'normal'
    return parseTalkStyle(window.localStorage.getItem(KEY))
  } catch {
    return 'normal'
  }
}

export function writeTalkStyle(style: TalkStyle): void {
  try {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(KEY, style)
  } catch { /* the choice still applies to this session; it just will not be remembered */ }
}
