/**
 * PARITY-2A PHASE 5 — "QUICK / THINK IT THROUGH" (report rows B1, B2, B5).
 *
 * No raw model names for owners: one switch. It changes NOTHING on Quick — every routing decision is
 * byte-identical to before — and on Think it only OPENS lanes that already exist:
 *
 *   · the council (four advisors + synthesis) is offered for any business question that is not a
 *     plain data lookup or a "keep it brief" question, instead of only strategic/analytical ones;
 *   · the main tool loop routes to Sonnet (not Haiku) and turns on the existing extended-thinking
 *     path (budget 4000, main.ts) and the existing reasoning protocol.
 *
 * NO NEW MODEL IDS. Opus stays where it was (explicit escalation only). The monthly Sonnet budget is
 * still a hard cap: Think never escalates past an exhausted budget — the owner gets Quick's model and
 * the answer says nothing it cannot back. Per device, like talk style.
 */

export type AnswerDepth = 'quick' | 'think'

/** Unknown/absent (a cached client, an old deploy) is Quick — i.e. exactly the old behaviour. */
export function parseAnswerDepth(v: unknown): AnswerDepth {
  return v === 'think' ? 'think' : 'quick'
}

/** The main loop's model after the owner's switch. Quick returns `routed` unchanged. */
export function modelForDepth(
  routed: 'haiku' | 'sonnet' | 'opus',
  depth: AnswerDepth | undefined,
  sonnetExhausted: boolean,
): 'haiku' | 'sonnet' | 'opus' {
  if (depth !== 'think') return routed
  if (routed === 'haiku' && !sonnetExhausted) return 'sonnet'
  return routed
}

/** Whether the main loop uses its existing extended-thinking path. Quick: the old rule, unchanged. */
export function thinkingForDepth(
  oldRule: boolean,
  depth: AnswerDepth | undefined,
  model: 'haiku' | 'sonnet' | 'opus',
): boolean {
  if (oldRule) return true
  // Haiku does not support extended thinking (main.ts) — Think on an exhausted budget stays off.
  return depth === 'think' && model !== 'haiku'
}

const KEY = 'aria.answerDepth.v1'

export function readAnswerDepth(): AnswerDepth {
  try {
    if (typeof window === 'undefined') return 'quick'
    return parseAnswerDepth(window.localStorage.getItem(KEY))
  } catch {
    return 'quick'
  }
}

export function writeAnswerDepth(d: AnswerDepth): void {
  try {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(KEY, d)
  } catch { /* applies to this session; just not remembered */ }
}

/**
 * PARITY-14+15 P2 (P9) — has THIS device ever chosen? If not, the business's default for the caller's
 * role (set by the owner in Settings › Aria capabilities) is the starting depth. A device choice always
 * wins over the default, so nothing an owner already picked changes.
 */
export function hasDeviceDepthChoice(): boolean {
  try {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}

