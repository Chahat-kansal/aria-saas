/**
 * PARITY-13 P2 (M7) — DICTATE INTO ANY ARIA FIELD. The Ask composer REPLACES its text with what was
 * said (a question is one utterance). A form field is different: the owner dictates a sentence, then
 * another, so dictation APPENDS — with a single space, or a new line after a full stop, and never
 * doubles a space. Pure.
 */
export function appendDictation(prev: string | null | undefined, said: string | null | undefined): string {
  const p = String(prev ?? '')
  const s = String(said ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return p
  if (!p.trim()) return s
  const sep = /[.!?]\s*$/.test(p) ? ' ' : /\s$/.test(p) ? '' : ' '
  return p + sep + s
}
