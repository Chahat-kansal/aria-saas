/**
 * SPEED-2 — the made-up-number check, for the CARDS.
 *
 * The council's paragraph has been checked against the owner's real figures since GROUNDING-TEETH, but its cards
 * never were. On 23 Dec 2026 the founder asked how the month was tracking and a card said tomorrow was "a $500–800
 * window" and to "expect 20–40% fewer walk-ins". Neither number came from anywhere.
 *
 * Works a sentence at a time. A sentence with a dollar figure, or a percentage that is not the weather or a
 * discount, that matches nothing real is removed; the rest of the card stays. A card left with nothing is dropped.
 * Pure.
 */
import { stripUngroundedNumbers } from './response-validator'
import type { AskBlock } from './ask-types'

const NOT_A_CLAIM = /\b(rain|showers?|forecast|chance|humid\w*|off|discount|promo\w*)\b/i

export function cleanSentences(text: string, anchors: number[]): string {
  if (!/[$%]/.test(text)) return text
  return text.split(/(?<=[.!?])\s+/).filter(s => {
    if (!/\$\s?\d/.test(s) && (!/\d\s?%/.test(s) || NOT_A_CLAIM.test(s))) return true
    return stripUngroundedNumbers(s, anchors).stripped.length === 0
  }).join(' ').trim()
}

type Loose = Record<string, unknown>
const clean = (o: Loose, key: string, anchors: number[]): boolean => {
  if (typeof o[key] !== 'string' || !o[key]) return true
  o[key] = cleanSentences(o[key] as string, anchors)
  return o[key] !== ''
}

/** Returns new blocks; the input is not changed. */
export function groundBlocks(blocks: AskBlock[], anchors: number[]): AskBlock[] {
  const out: AskBlock[] = []
  for (const b of blocks) {
    const c = { ...(b as unknown as Loose) }
    if (c.type === 'text' || c.type === 'lead') { if (!clean(c, 'content', anchors)) continue }
    else if (c.type === 'alert_card') { clean(c, 'message', anchors); if (!clean(c, 'title', anchors)) continue }
    else if (c.type === 'brain_readouts' && Array.isArray(c.items)) {
      c.items = (c.items as Loose[]).map(i => ({ ...i })).filter(i => clean(i, 'text', anchors))
      if ((c.items as Loose[]).length === 0) continue
    } else if (c.type === 'action_list' && Array.isArray(c.items)) {
      // The action itself stays; only an invented reason under it goes.
      c.items = (c.items as Loose[]).map(i => ({ ...i })).filter(i => { clean(i, 'sub', anchors); return clean(i, 'title', anchors) })
      if ((c.items as Loose[]).length === 0) continue
    }
    out.push(c as unknown as AskBlock)
  }
  return out
}
