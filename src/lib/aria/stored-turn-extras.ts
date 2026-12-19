import type { AskBlock } from '@/lib/aria/ask-types'

/**
 * PARITY-2A PHASE 1 — READ A STORED ANSWER'S CHARTS AND FOLLOW-UP CHIPS BACK.
 *
 * ONE reader for both surfaces (the default Ask surface's `openThread` and classic's
 * `loadConversation`), so a reopened thread cannot render differently on the two — failure pattern
 * #4. The writer is `attachTurnExtras` in `ask/pipeline/turn-persistence.ts`.
 *
 * The stored JSONB is untrusted shape-wise (hand-edited rows, older writers), so anything that is not
 * a block object with a string `type`, or not a non-empty string chip, is dropped rather than handed
 * to a renderer. A message stored before Phase 1 has neither key and gets `{}` — it renders exactly as
 * it did before, never with an invented chip.
 */
export function storedTurnExtras(m: { blocks?: unknown; followups?: unknown }): {
  blocks?: AskBlock[]
  followups?: string[]
} {
  const out: { blocks?: AskBlock[]; followups?: string[] } = {}
  if (Array.isArray(m.blocks)) {
    const blocks = m.blocks.filter(
      (b): b is AskBlock => !!b && typeof b === 'object' && typeof (b as { type?: unknown }).type === 'string',
    )
    if (blocks.length > 0) out.blocks = blocks
  }
  if (Array.isArray(m.followups)) {
    const f = m.followups.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 3)
    if (f.length > 0) out.followups = f
  }
  return out
}
