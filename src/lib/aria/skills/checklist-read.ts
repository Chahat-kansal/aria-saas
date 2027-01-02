/**
 * S2-2 — A CHECKLIST THE SHOP ALREADY HAS BECOMES STEPS. Pasted words are split by code. A photo is read first (checklist-photo.ts) and then goes through the
 * same split. Nothing is saved until the owner has seen the steps and pressed. Pure: the page uses it too.
 */
const MARK = /^\s*(?:[-*•–◦▪☐☑✓✔□■]|\[[ xX]?\]|\(?\d{1,2}[.):]|\(?[a-z][.)](?=\s))\s*(?:\[[ xX]?\]\s*)?/

/** A first line that carries no mark while the lines under it do, or ends with a colon, is the list's name. */
export function readChecklist(raw: string): { name: string | null; steps: string[] } {
  const lines = raw.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean)
  // One line with the steps run together: "1. Lights 2. Fridge 3. Till".
  const only = lines.length === 1 ? lines[0].split(/\s+(?=\(?\d{1,2}[.)]\s)|\s*[•☐□]\s*|\s*;\s*/).filter(Boolean) : []
  const rows = only.length > 1 ? only : lines, marked = rows.filter(r => MARK.test(r)).length
  const title = rows.length > 1 && !MARK.test(rows[0]) && (marked >= rows.length - 1 || /:\s*$/.test(rows[0])) ? rows.shift()! : null
  const steps: string[] = []
  for (const r of rows) {
    const t = r.replace(MARK, '').replace(/^#+\s*/, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
    if (t.length < 2) continue
    // A line with no mark under marked ones is the rest of the one above.
    if (marked >= 2 && !MARK.test(r) && steps.length) { steps[steps.length - 1] = (steps[steps.length - 1] + ' ' + t).slice(0, 300); continue }
    if (!steps.some(s => s.toLowerCase() === t.toLowerCase())) steps.push(t.slice(0, 300))
  }
  return { name: title ? title.replace(/^#+\s*/, '').replace(/[:*]+\s*$/, '').replace(/\*\*/g, '').trim().slice(0, 60) || null : null, steps }
}
export const cleanSteps = (steps: readonly string[]): string[] => steps.map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).map(s => s.slice(0, 300))
