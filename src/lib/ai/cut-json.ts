/**
 * A model reply cut off at its output limit is valid JSON up to the cut. This keeps the parts that were
 * finished (whole fields, whole list items) and drops the one being written, so nothing half-said is shown.
 * Returns null when the text is not a cut-off object, or nothing in it was finished. Pure.
 */
export function finishedPartOf(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{')
  if (start < 0) return null
  const s = text.slice(start)
  const stack: string[] = []
  let inString = false, escaped = false, best: string | null = null
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{' || c === '[') stack.push(c)
    else if (c === '}' || c === ']') {
      stack.pop()
      if (stack.length === 0) return null // complete: the ordinary parser's job, not this one's
      if (stack.length === 2 && stack[1] === '[') best = s.slice(0, i + 1) + ']}' // a list item ended
      else if (stack.length === 1) best = s.slice(0, i + 1) + '}'                 // a field ended
    } else if (c === ',' && stack.length === 1) best = s.slice(0, i) + '}'
  }
  if (!best) return null
  try { return JSON.parse(best) as Record<string, unknown> } catch { return null }
}
