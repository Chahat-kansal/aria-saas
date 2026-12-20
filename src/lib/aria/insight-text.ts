// FIX-ROUND-5 P5 (phone audit 4, U1 — major) — what a page-insight card may show.
//
// The Cash flow card printed "…so the first sale can be rung up. **Do that now: add your products at
// ariaos.site/menu/my" — three faults in one line:
//   1. the reply was cut at the token cap mid-word (max_tokens 80);
//   2. the unclosed ** survived the paired-only markdown strip;
//   3. the model wrote a URL — the PUBLIC shop page — as the place to add products.
// Every insight now goes through finishInsight(): plain text, only COMPLETE sentences, and no sentence
// that carries a model-written URL or app path. The card's "Take action" link comes from the route's
// own `link` through insightAction() — a real app route — never from the model's text.

import { stripMarkdownToPlainText } from './markdown-lite'

/**
 * A sentence ends at . ! ? (optionally followed by a closing quote/bracket) and then a space or the end.
 * A . ! ? NOT followed by a space ("A$4.20", "ariaos.site") is inside the sentence, not its end.
 */
const SENTENCE = /(?:[^.!?]|[.!?](?=[^\s.!?"'”’)\]]))*[.!?]+["'”’)\]]*(?=\s|$)/g

/** A model-written link: a scheme, a www., a bare domain with a path, or an app path like /pos/products. */
const URLISH = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(?:site|com|au|io|app|net|org)\b|(?:^|\s)\/[a-z][a-z0-9-]*\/)/i

/** Split into sentences; text after the last terminator (an unfinished sentence) is NOT returned. */
export function completeSentences(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(SENTENCE)) {
    const s = m[0].trim()
    if (s && /[a-z0-9]/i.test(s)) out.push(s)
  }
  return out
}

/**
 * Raw model text → what the card shows, or null when nothing honest is left. A reply cut at the token
 * cap ends in an unfinished sentence, which completeSentences() never returns — whether or not the
 * provider flagged the cut.
 */
export function finishInsight(raw: string | null | undefined): string | null {
  if (!raw) return null
  const plain = stripMarkdownToPlainText(raw.trim())
  if (!plain) return null
  const sentences = completeSentences(plain).filter(s => !URLISH.test(s))
  const text = sentences.join(' ').trim()
  return text || null
}
