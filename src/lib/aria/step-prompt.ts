/**
 * ASK-LOOK-1 — what a "Do it" button sends.
 *
 * Live, 23 Dec 2026: the step "Confirm holiday hours before Christmas Eve" carried the prompt "I've confirmed
 * Sip's holiday trading hours", so tapping Do it told Aria the job was already done. A button must ask for the
 * step, never claim it. Old saved answers carry such prompts too, so this runs when the button is tapped.
 */
const CLAIMS_DONE = /^\s*(ok(ay)?,?\s+)?(i|we)(['’]?(ve|m|re)\b|\s+(have|am|are|did|just|already)\b)|^\s*(i|we)\s+(confirmed|processed|updated|called|checked|sent|changed|asked|set|added|finished|completed|ordered)\b|^\s*done\b/i

export function stepPrompt(prompt: string | null | undefined, title?: string | null, sub?: string | null): string {
  const p = (prompt ?? '').trim()
  if (p && !CLAIMS_DONE.test(p)) return p
  const step = (title ?? '').trim()
  if (!step) return p
  const detail = (sub ?? '').trim()
  return `Help me with this step now: ${step.replace(/[.!]+$/, '')}.${detail ? ` ${detail}` : ''}`
}
