import type { AskBlock } from '@/lib/aria/ask-types'
import type { Work } from '@/lib/aria/how-worked'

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
export function storedTurnExtras(m: { blocks?: unknown; followups?: unknown; work?: unknown }): {
  blocks?: AskBlock[]
  followups?: string[]
  work?: Work
} {
  const out: { blocks?: AskBlock[]; followups?: string[]; work?: Work } = {}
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
  // FEAT-186 (B3) — only a record that is whole: a half-read one would describe work that did not happen.
  const w = m.work as Partial<Work> | null | undefined
  if (w && typeof w === 'object' && Number.isFinite(w.secs) && Array.isArray(w.tools)) {
    const tools = w.tools.filter(t => !!t && typeof t.name === 'string' && Number.isFinite(t.ms)).slice(0, 40)
    if (tools.length > 0 || w.council === true) out.work = { secs: Number(w.secs), tools: tools.map(t => ({ name: t.name, ms: t.ms })), council: w.council === true, figures: 0 }
  }
  return out
}
