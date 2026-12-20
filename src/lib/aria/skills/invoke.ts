/**
 * PARITY-10 — does this message invoke a skill? Pure and import-light (run-turn's decide() calls it on
 * every turn). A `/word` at the start of the message offers the `skill` lane, which DECLINES any word it
 * does not know — so an unknown slash costs one regex and changes nothing downstream.
 */
export const SKILL_SLASH_RE = /^\s*\/([a-z][a-z0-9-]{1,40})(?=\s|$)/i

/** PARITY-10 P2 — "save this as a skill", "turn that into a skill called Monday order", "teach Aria this". */
export const TEACH_RE = /\b(save|turn|make|keep)\s+(this|that|it|these steps)(\s+(as|into)\s+(an?\s+)?|\s+an?\s+)(skill|job)\b|\bteach\s+(aria|yourself)\s+(this|that)\b/i

export function isSkillInvocation(message: string): boolean {
  return SKILL_SLASH_RE.test(message) || TEACH_RE.test(message)
}
