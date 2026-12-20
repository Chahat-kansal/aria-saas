/**
 * PARITY-13 P4 (M4) — VOICE → ARTIFACT. A spoken request arrives with the filler of speech ("um",
 * "okay Aria", "can you like…"), and the artifact maker's detector (BRAIN-8 `detectArtifactRequest`)
 * reads the START of the sentence. This cleans the transcript so "Um, okay Aria, make a poster for
 * Friday's special" reaches the artifact maker exactly as the typed request would.
 *
 * One deliberate addition: a SPOKEN poster / flyer / sign request (with no "image", "photo",
 * "picture" or "graphic") is made a PRINTABLE poster. Said aloud in a shop, "make a poster for
 * Friday's special" means a sign to print and put up — BRAIN-8 claims printable posters as laid-out
 * pages with real text (PDF + PNG + HTML), which is a superset of a generated image. Typed requests
 * are untouched: this runs only on hands-busy voice turns. Pure.
 */
const FILLERS = /^(?:\s*(?:um+|uh+|erm+|er|ah+|hmm+|okay|ok|so|right|well|hey|hi|alright|like)\b[\s,.!]*)+/i
const WAKE = /^\s*(?:hey\s+|ok(?:ay)?\s+)?aria\b[\s,.!:]*/i
const MID_FILLERS = /\b(?:um+|uh+|erm+)\b[\s,]*/gi

export function spokenToRequest(transcript: string | null | undefined): string {
  let t = String(transcript ?? '').replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 3; i++) t = t.replace(FILLERS, '').replace(WAKE, '')
  t = t.replace(MID_FILLERS, '').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  t = t.charAt(0).toUpperCase() + t.slice(1)
  const posterAsk = /\b(poster|flyer|sign|notice)\b/i.test(t) && !/\b(image|photo|picture|graphic|printable|print|a3|a4|pdf)\b/i.test(t)
  if (posterAsk) t = t.replace(/\b(a|an|the)\s+(poster|flyer|sign|notice)\b/i, (_m, art: string, noun: string) => (art.toLowerCase() === 'the' ? 'the' : 'a') + ' printable ' + noun)
  return t
}
