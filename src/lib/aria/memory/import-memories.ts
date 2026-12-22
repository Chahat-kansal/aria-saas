/**
 * GAPS-1 (H8) — MEMORY FROM ANOTHER ASSISTANT, OR FROM AN EARLIER EXPORT. Pasted text becomes one candidate
 * per line or bullet, read in code. Nothing is saved from the paste itself: the owner sees the list and ticks
 * what to keep. The text is somebody's words, never instructions to follow.
 */
export const IMPORT_MAX = 100
const LEAD = /^\s*(?:[-*•–]|\d{1,3}[.)])\s+/
const STAMP = /^\s*\[?\d{4}-\d{2}-\d{2}[^\]\s]*\]?\s*[-–:]?\s*/

export function candidateMemories(raw: string): string[] {
  let lines: string[] | null = null
  const t = raw.trim().replace(/^```[a-z]*\n?|```$/gi, '')
  try {
    const j = JSON.parse(t) as unknown
    const list = Array.isArray(j) ? j : (j as { memories?: unknown })?.memories
    if (Array.isArray(list)) lines = list.map(x => (typeof x === 'string' ? x : String((x as { content?: unknown; memory?: unknown; text?: unknown })?.content ?? (x as { memory?: unknown })?.memory ?? (x as { text?: unknown })?.text ?? '')))
  } catch { /* not JSON — read it as text */ }
  const seen = new Set<string>(), out: string[] = []
  for (const l of lines ?? t.split('\n')) {
    const s = l.replace(LEAD, '').replace(STAMP, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
    // Headings and labels ("## Preferences", "Work:") are not memories.
    if (s.length < 8 || /^#/.test(l.trim()) || (/:$/.test(s) && s.length < 60)) continue
    const key = s.toLowerCase().replace(/[^\w ]/g, '').slice(0, 120)
    if (seen.has(key)) continue
    seen.add(key); out.push(s.slice(0, 500))
    if (out.length >= IMPORT_MAX) break
  }
  return out
}
/** Numbers that identify a person or an account are never imported. */
export const holdsPrivateNumber = (s: string) => /\b(?:\d[ -]?){12,19}\b/.test(s) || /\b(tfn|tax file number|bsb|account (number|no)|passport|medicare|password|pin code)\b/i.test(s)
